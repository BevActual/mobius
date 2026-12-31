import { saveBeforeQuit, saveTypedOnHandBack } from '../../common/basics/saveBeforeQuit';
import { RowMark } from '../../common/library/RowMark';
import { noteView, viewOf } from '../../common/pages/doc-places';
import { EmptyState } from '../../common/basics/EmptyState';
import { SheetPreview } from '../../common/library/StartChoices';
import { SHEET_STARTS } from '../../common/library/starts';
import { ContextMenu } from '../../common/basics/ContextMenu';
import { useContext, useEffect, useLayoutEffect, useRef, useState, useSyncExternalStore, type ClipboardEvent, type KeyboardEvent, type PointerEvent as ReactPointerEvent, type ReactNode, useMemo } from 'react';
import { createPortal } from 'react-dom';
import type { CellChange, RuleTone, SheetChart, SheetName, SheetView } from '@mobius/shared';
import { useWideWindow } from '../../common/basics/wide-window';
import { copiedNumber } from '../../common/between/number-source';
import { useIn, useInEntry } from '../../common/between/handing';
import { tableOf } from '../../common/between/hand-table';
import { onCommand } from '../../common/basics/commands';
import { SHOW_COMMENTED } from '../../common/pages/Comments';
import { KEPT_EVENT, keepTurn, keptTurns, turnId } from '../../review/ReviewStrip';
import { turnShown } from '../../review/shown-turn';
import { AppSidebar, SidebarSearch } from '../../ui/AppSidebar';
import { cellName, changedCells, chartData, closeFormula, hasFooter, columnName, FUNCTIONS, FUNCTION_GROUPS, fillSeries, filterChoices, findCells, cellShown, nextError, parseRange, nextShownRow, replaceIn, inRange, NUMBER_FORMATS, shiftFormats, type NumberFormat, isError, isFigure, jump, numberIn, parseCsv, pasted, quickTarget, rangeName, rangeOf, rangeSize, refsIn, regionAround, selectionGlance, sparkShape, sparklineOf, selectionStats, shiftFormula, sortedRows, withoutDuplicates, toTableHtml, toTsv, typingFunction, wantsRef, type Range } from './sheets-view';
import { useUndoKeys } from '../../common/basics/undo-keys';
import { grow, mergeMap, merged, mergeNames, parseMerges, shiftMerges, shiftSizes, stepFrom, touchesMerge, unmerged } from './sheets-merge';
import { cellsBack, stillChanged } from '../../review/put-back';
import { readAfter, readBefore } from '../../review/readBefore';
import { paintStyle, RULE_TONES, toneColour } from './sheets-rules';
import { allChecks, allHave, allOpen, cellLook, choicesIn, isTicked, MAX_STYLED, nextOpen, restyle, tableStyles, TABLE_TONES, type StyleChange } from './sheets-styles';
import { SheetPickDialog } from './SheetPick';
import { SheetRulesDialog } from './SheetRules';
import { GoalSeekDialog } from './SheetGoalSeek';
import { NameManagerDialog, isCellName } from './SheetNames';
import { SheetPivotDialog } from './SheetPivot';
import { SheetCompareDialog } from './SheetCompare';
import { withoutTotal } from './sheets-compare';
import { pivotStyles, tableAround } from './sheets-pivot';
import './sheets.css';
import { type SheetElse, type SheetsState } from './useSheets';
import { arrive } from '../../common/basics/arrive';
import { rowsOf, useRowsToDraw } from './sheets-rows';
import { FILTERS_KEY, readKept, TYPING_KEY, useFiltered, writeKept } from './sheets-filtered';
import { COL_W, textWidth, useSheetSums } from './sheets-sums';
import { ChangeBar, TryAnotherContext, WhyThis } from '../../review/ReviewBar';
import { SheetChartCards } from './SheetCharts';
import { SelectionStat, SelectionStats, SheetSums, SheetTabs } from './SheetFoot';
import { changeSays, footSums, type ChangeSays } from './sheets-says';
import { SideNew, type Start } from '../../common/library/SideNew';
import { FromMobius } from '../../common/between/FromMobius';
import { useOnlySpace, type ListSpace } from '../../common/library/NotesSidebar';
import { onFindKey } from '../../ui/find-box';
import { Button, Chart, Dialog, Menu, PanelTab, PointMenu, TextField, ToolbarControls, ToolbarItem, ToolbarUndoFrom, ONE_BAR, useContextualTab, useNoSide, useOneBar, useToolbarTabs, UndoToast, type MenuEntry, useListPlace } from '../../ui';
import { SheetsBar, type CellStyles, type ToneEntry } from './SheetsBar';
import { SheetCard } from './SheetCard';
import { AppGlance, useGlanceSlot } from '../../common/basics/PanelSlots';
import { afterPaint } from '../../ui/frame';
import { saveToPdfs } from '../../common/pages/save-pdf';
import { useMadeWorld } from '../../common/made/made-data';
import { cellsCard } from './sheets-kept';
import { onCellsAsked, takeCells } from './sheets-landing';
import { holdTheirs, SHEET_STEPS, type Step } from './sheets-steps';
import { broughtHere } from '../../common/between/hand-table';

/** The open sheet's selection, for the Glance in the Mobius panel: the grid publishes it, the panel's Glance reads it. */
type GlanceSelection = { range: string; facts: { label: string; value: string }[] } | null;
let glanceSelection: GlanceSelection = null;
const glanceListeners = new Set<() => void>();
const publishSelection = (next: GlanceSelection) => {
  if (JSON.stringify(next) === JSON.stringify(glanceSelection)) return;
  glanceSelection = next;
  glanceListeners.forEach((l) => l());
};
const watchSelection = (l: () => void) => { glanceListeners.add(l); return () => { glanceListeners.delete(l); }; };

/** Sheets' Glance (Instrument, "The Mobius panel: slots"): the sum, average and count of the selected cells, shown
 * while more than one cell is selected. */
export function SheetsGlance() {
  const slot = useGlanceSlot();
  const selection = useSyncExternalStore(watchSelection, () => glanceSelection);
  if (!slot || !selection) return null;
  return <AppGlance slot={slot} title={`Selected ${selection.range}`} facts={selection.facts} />;
}

/** Asks for a workbook's new name; what is wrong with one is said under it. */
function RenameWorkbook({ name, onRename, onClose }: { name: string; onRename: (next: string) => Promise<string | null>; onClose: () => void }) {
  const [next, setNext] = useState(name);
  const [problem, setProblem] = useState<string | null>(null);
  const rename = async () => {
    if (!next.trim()) return;
    const wrong = next.trim() === name ? null : await onRename(next.trim());
    if (wrong) setProblem(wrong); else onClose();
  };
  return (
    <Dialog open onOpenChange={(o) => { if (!o) onClose(); }} title="Rename workbook"
      actions={<><Button onClick={onClose}>Cancel</Button><Button kind="primary" disabled={!next.trim()} onClick={() => void rename()}>Rename</Button></>}>
      <form aria-label="Rename workbook" onSubmit={(e) => { e.preventDefault(); void rename(); }}>
        <TextField label="Name" value={next} onChange={(v) => { setNext(v); setProblem(null); }} maxLength={80} autoFocus onFocus={(e) => e.currentTarget.select()} />
      </form>
      {problem && <p className="field-error" role="alert">{problem.charAt(0).toUpperCase() + problem.slice(1)}.</p>}
    </Dialog>
  );
}

/** What a workbook's own rows open wherever they stand (the name's menu, the list): its rename box, and Undo for one put
 *  in the Trash. With the sheet itself, as with the Desk on there is no list beside it. */
function BookBoxes({ sheets }: { sheets: SheetsState }) {
  return (
    <>
      {sheets.justTrashed && createPortal(<UndoToast text={`Moved “${sheets.justTrashed.name}” to the Trash`} onUndo={() => void sheets.restoreWorkbook()} onDismiss={sheets.clearJustTrashed} />, document.body)}
      {sheets.renamingWorkbook && <RenameWorkbook name={sheets.renamingWorkbook} onClose={() => sheets.setRenamingWorkbook(null)} onRename={async (next) => {
        const done = await sheets.renameWorkbook(sheets.renamingWorkbook!, next);
        return typeof done === 'string' ? done : null;
      }} />}
    </>
  );
}

/** The workbooks, each with its sheets. */
export function SheetsSidebar({ sheets, pin, changed, starts, onStart, space = null }: { /** The space the window is in (docs/design/spaces.md): the list can be narrowed to the workbooks it holds, and a workbook's menu adds it or takes it out. */ space?: ListSpace | null; sheets: SheetsState; pin?: ReactNode; changed?: ReadonlySet<string>; starts?: readonly Start[]; onStart?: (prompt: string) => void }) {
  const [query, setQuery] = useState('');
  const [only, setOnly] = useOnlySpace();
  const [bookMenu, setBookMenu] = useState<{ x: number; y: number; name: string } | null>(null);
  // A workbook Mobius changed in its last turn opens when none is, once, so a visit after asking lands on it.
  const offered = useRef(false);
  useEffect(() => {
    if (offered.current || here || !changed?.size) return;
    const book = sheets.workbooks.find((w) => changed.has(w.name));
    if (!book) return;
    offered.current = true;
    sheets.openIfIdle(book.name, book.sheets[0] ?? 'Sheet 1');
  }, [changed, sheets.workbooks]); // eslint-disable-line react-hooks/exhaustive-deps
  const here = sheets.data;
  // Search matches a workbook's name or the name of one of its sheets.
  const q = query.trim().toLowerCase();
  // In a space the list can be only the workbooks the space holds; a search still looks through all of them.
  const narrowed = Boolean(space && only && !q);
  const shownBooks = q ? sheets.workbooks.filter((w) => w.name.toLowerCase().includes(q) || w.sheets.some((s) => s.toLowerCase().includes(q))) : narrowed ? sheets.workbooks.filter((w) => space!.holds(w.name)) : sheets.workbooks;
  return (
    // The shared sidebar's spacing and search, as every other app's list; the panel's own header names it Workbooks.
    <AppSidebar label="Sheets" className="sheets-side">
      <SideNew item="workbook" onNew={() => void sheets.createWorkbook('Workbook')} {...(starts ? { starts } : {})} {...(onStart ? { onStart } : {})} />
      <SidebarSearch label="Search sheets" value={query} onChange={setQuery} />
      {space && !q && !narrowed && <button type="button" className="side-space" title={`List only the workbooks that are in ${space.name}`} onClick={() => setOnly(true)}>Only {space.name}</button>}
      {space && narrowed && (
        <div className="side-space-head">
          <span className="side-title">{space.name}</span>
          <button type="button" className="strip-btn notes-tag-clear" aria-label="Show every workbook" title={`Show every workbook, not only those in ${space.name}`} onClick={() => setOnly(false)}>
            <svg viewBox="0 0 20 20" aria-hidden="true"><path d="M6 6l8 8M14 6l-8 8" /></svg>
          </button>
        </div>
      )}
      <nav aria-label="Workbooks">
        {query.trim() && shownBooks.length === 0 && <p className="side-empty">No workbooks match.</p>}
        {space && narrowed && shownBooks.length === 0 && <p className="side-empty">No workbooks are in {space.name} yet. A workbook’s menu adds it.</p>}
        {/* No "Workbooks" heading under a panel already called Workbooks; an empty list says nothing, the page does. */}
        {shownBooks.length > 0 && <ul role="list" className="ui-side-list">
          {shownBooks.map((w) => (
            <li key={w.name}>
              <button type="button" className="list-row" data-proposed={changed?.has(w.name) || undefined} aria-current={here?.workbook === w.name ? 'page' : undefined} onContextMenu={(e) => { e.preventDefault(); setBookMenu({ x: e.clientX, y: e.clientY, name: w.name }); }} onClick={() => void sheets.open(w.name, here?.workbook === w.name ? here.sheet : w.sheets[0] ?? 'Sheet 1')}>
                <span className="list-name">{w.name}</span>
                <RowMark changed={changed?.has(w.name) === true} changedTitle="Changed by Mobius in its last turn" />
                {!changed?.has(w.name) && <span className="list-count">{w.sheets.length > 1 ? w.sheets.length : ''}</span>}
              </button>
            </li>
          ))}
        </ul>}
        <FromMobius items={sheets.workbooks.filter((w) => changed?.has(w.name)).map((w) => ({ key: w.name, name: w.name, current: here?.workbook === w.name, onOpen: () => void sheets.open(w.name, w.sheets[0] ?? 'Sheet 1') }))} />
      </nav>
      {bookMenu && (
        <ContextMenu x={bookMenu.x} y={bookMenu.y} label={bookMenu.name} onClose={() => setBookMenu(null)} items={[
          { label: 'Open', run: () => { const w = sheets.workbooks.find((b) => b.name === bookMenu.name); if (w) void sheets.open(w.name, w.sheets[0] ?? 'Sheet 1'); } },
          ...(sheets.canRename ? [{ label: 'Rename…', run: () => sheets.setRenamingWorkbook(bookMenu.name) }] : []),
          ...(space ? [space.holds(bookMenu.name) ? { label: `Remove from ${space.name}`, run: () => space.remove(bookMenu.name) } : { label: `Add to ${space.name}`, run: () => space.add(bookMenu.name, bookMenu.name) }] : []),
          ...(window.mobius.files?.trash ? [{ label: 'Move to Trash', danger: true, separated: true, run: () => void sheets.trashWorkbook(bookMenu.name) }] : []),
        ]} />
      )}
    </AppSidebar>
  );
}

type Pos = { r: number; c: number };
type Change = CellChange;
/** A cell being typed in, in the cell itself or in the formula bar, and where the caret is. */
type Edit = { at: Pos; text: string; where: 'cell' | 'bar'; caret: number };

// The ranges a formula names take the shared content colours, in this order (sheets.css tints the cells to match).
const REF_COLORS = ['var(--c-blue)', 'var(--c-amber)', 'var(--c-green)', 'var(--c-violet)', 'var(--c-pink)', 'var(--c-teal)'];
const keep = (e: { preventDefault: () => void }) => e.preventDefault();

/** Per sheet, kept on this device: column widths, and whether the first row is a header. */
const WIDTHS_KEY = 'mobius.sheets.widths';
const HEADER_KEY = 'mobius.sheets.header';
/** Per sheet, kept on this device: how each column shows its numbers (the CSV keeps them plain). */
const FORMATS_KEY = 'mobius.sheets.formats';
/** SUBTOTAL's number for each quick sum: while a filter hides rows, a sum put in counts the ones in view, as in Excel. */
const SUBTOTAL_OF = { SUM: 9, AVERAGE: 1, MIN: 5, MAX: 4, COUNT: 2 } as const;
/** Per sheet, kept on this device: a frozen first column. */
const FREEZE_KEY = 'mobius.sheets.freeze';
const CARDS_KEY = 'mobius.sheets.charts-away';
const SUMS_KEY = 'mobius.sheets.sums';
/** The innermost function the caret sits in the brackets of, for the hint under the formula. */
function functionAround(text: string, caret: number): (typeof FUNCTIONS)[number] | null {
  let depth = 0;
  for (let i = caret - 1; i >= 0; i--) {
    const ch = text[i];
    if (ch === ')') depth++;
    else if (ch === '(') {
      if (depth === 0) {
        const m = /([A-Za-z]+(?:\.[A-Za-z0-9]+)*)$/.exec(text.slice(0, i));
        return m ? FUNCTIONS.find((f) => f.name === m[1]!.toUpperCase()) ?? null : null;
      }
      depth--;
    }
  }
  return null;
}

const Icon = ({ d }: { d: string }) => <svg viewBox="0 0 20 20" aria-hidden="true"><path d={d} /></svg>;
const ICONS = {
  undo: 'M7.5 5.5 4 9l3.5 3.5M4.5 9H12a4 4 0 0 1 0 8h-2',
  redo: 'M12.5 5.5 16 9l-3.5 3.5M15.5 9H8a4 4 0 0 0 0 8h2',
  sum: 'M14.5 4.5h-9l5 5.5-5 5.5h9',
  table: 'M3.5 4.5h13v11h-13zM3.5 8.5h13M3.5 12h13M8 4.5v11',
  sort: 'M6 4v12M3.5 13.5 6 16l2.5-2.5M11 6h6M11 10h4.5M11 14h3',
  header: 'M3.5 4.5h13v11h-13zM3.5 8h13',
  format: 'M14.5 5.5l-9 9M6.5 5a1.5 1.5 0 1 0 0 3 1.5 1.5 0 0 0 0-3zM13.5 12a1.5 1.5 0 1 0 0 3 1.5 1.5 0 0 0 0-3z',
  fill: 'M4 9.5 9.5 4l6 6-5.5 5.5a1.4 1.4 0 0 1-2 0l-4-4a1.4 1.4 0 0 1 0-2zM4 10h11.5M3.5 17.5h13',
  ink: 'M6 14.5 10 4l4 10.5M7.4 11h5.2M3.5 17.5h13',
  align: 'M4 5h12M4 8.5h8M4 12h12M4 15.5h8',
  border: 'M3.5 3.5h13v13h-13zM10 3.5v13M3.5 10h13',
};

/** Sheets' own tabs in the top bar (View is the shell's): Home, Insert, Formulas and Data, as in Excel. */
const SHEET_TABS = [{ id: 'home', label: 'Home', key: 'H' }, { id: 'insert', label: 'Insert', key: 'N' }, { id: 'formulas', label: 'Formulas', key: 'M' }, { id: 'data', label: 'Data', key: 'A' }] as const;
function SheetToolbarTabs() {
  useToolbarTabs(SHEET_TABS);
  return null;
}
const chartIcon = <svg viewBox="0 0 20 20" aria-hidden="true"><path d="M4 16V9M8.5 16V5M13 16v-5M3 16.5h14" /></svg>;
/** The Chart tab, while a chart under the grid is chosen. */
function ChartTab({ when }: { when: boolean }) {
  useContextualTab({ id: 'chart', label: 'Chart', icon: chartIcon, key: 'J', when });
  return null;
}
const CHART_KINDS: { id: SheetChart['kind']; label: string }[] = [{ id: 'column', label: 'Column' }, { id: 'line', label: 'Line' }, { id: 'area', label: 'Area' }];
const toolText = (label: string, title: string, onClick: () => void, extra: { pressed?: boolean; disabled?: boolean; danger?: boolean; className?: string } = {}) => (
  <button type="button" className={`strip-btn bar-text-btn${extra.className ? ` ${extra.className}` : ''}`} title={title} disabled={extra.disabled} data-danger={extra.danger || undefined}
    {...(extra.pressed === undefined ? {} : { 'aria-pressed': extra.pressed })} onMouseDown={keep} onClick={onClick}>{label}</button>
);

/**
 * The small bar at a block of chosen cells: the few things done most to a selection, and Ask Mobius. It sits under the
 * block's last cell, and stays away while the mouse is still choosing or the grid scrolls.
 */
function CellSelectionBar({ grid, at, children }: { grid: HTMLDivElement | null; at: string; children: ReactNode }) {
  const [place, setPlace] = useState<{ top: number; left: number } | null>(null);
  const [down, setDown] = useState(false);
  useLayoutEffect(() => {
    if (!grid || down) { setPlace(null); return undefined; }
    const measure = () => {
      const el = grid.querySelector<HTMLElement>(`[data-cell="${at}"]`);
      const cell = el?.getBoundingClientRect();
      const box = grid.getBoundingClientRect();
      // Out of sight is also under what stays put while the sheet scrolls: the letters, a header row, the row
      // numbers and a frozen first column. A bar for cells that cannot be seen would only cover other cells.
      const bottomOf = (q: string) => grid.querySelector<HTMLElement>(q)?.getBoundingClientRect().bottom ?? box.top;
      const rightOf = (q: string) => grid.querySelector<HTMLElement>(q)?.getBoundingClientRect().right ?? box.left;
      const frozen = grid.hasAttribute('data-freeze');
      // (A cell that is itself in the header row or the frozen column stays put with it, and is never under it.)
      const top = el?.closest('.sheet-header-row') ? box.top : Math.max(box.top, bottomOf('thead'), bottomOf('.sheet-header-row'));
      const left = frozen && el?.matches('tr > :nth-child(2)') ? box.left : Math.max(box.left, rightOf('tbody th'), frozen ? rightOf('tbody tr > :nth-child(2)') : box.left);
      if (!cell || cell.bottom <= top || cell.top > box.bottom || cell.right <= left || cell.left > box.right) { setPlace(null); return; }
      setPlace({ top: Math.min(cell.bottom + 6, box.bottom - 36), left: Math.max(box.left + 8, Math.min(cell.left, box.right - 360)) });
    };
    measure();
    grid.addEventListener('scroll', measure);
    window.addEventListener('resize', measure);
    return () => { grid.removeEventListener('scroll', measure); window.removeEventListener('resize', measure); };
  }, [grid, at, down]);
  useEffect(() => {
    if (!grid) return undefined;
    const press = (e: MouseEvent) => { if (e.button === 0) setDown(true); };
    const lift = () => setDown(false);
    grid.addEventListener('mousedown', press);
    window.addEventListener('mouseup', lift);
    return () => { grid.removeEventListener('mousedown', press); window.removeEventListener('mouseup', lift); };
  }, [grid]);
  if (!place) return null;
  return createPortal(
    <div className="selection-bar sheet-selection" role="toolbar" aria-label="Chosen cells" style={{ position: 'fixed', top: place.top, left: place.left }} onMouseDown={keep}>{children}</div>,
    document.body,
  );
}

/** With the Desk on: what Mobius did in its own words, then Why, Undo and Keep. Trying it another way is under Why. */
function DeskChange({ did, conversation, onKeep, onUndo }: { did: string; conversation: string; onKeep: () => unknown; onUndo: () => Promise<string | undefined> }) {
  const again = useContext(TryAnotherContext);
  return (
    <TryAnotherContext.Provider value={null}>
      <ChangeBar floating who={did} why={<><WhyThis conversation={conversation} />{again && <button type="button" className="review-btn" title="Put it back and ask Mobius to do it another way" onClick={() => void onUndo().then((wrong) => { if (!wrong) again(); })}>Try another</button>}</>}
        onKeep={onKeep} onDiscard={onUndo} discardTitle="Put this sheet back as it was before that turn" keepTitle="Keep what Mobius changed in that turn" />
    </TryAnotherContext.Provider>
  );
}

/** What answers Mobius's change, by the cells it changed: under them, else beside them, wherever no filled cell would be
 *  covered; at the foot of the sheet when neither has room or the cells are scrolled out of sight. */
function BesideChange({ grid, at, children }: { grid: HTMLDivElement | null; /** The changed cells, so a new change is measured again. */ at: string; children: ReactNode }) {
  const bar = useRef<HTMLDivElement>(null);
  const [place, setPlace] = useState<{ top: number; left: number } | null>(null);
  useLayoutEffect(() => {
    const el = bar.current;
    if (!grid || !el) return undefined;
    const measure = () => {
      const box = grid.getBoundingClientRect();
      const size = el.getBoundingClientRect();
      const head = grid.querySelector('thead')?.getBoundingClientRect().bottom ?? box.top;
      const side = grid.querySelector('tbody th')?.getBoundingClientRect().right ?? box.left;
      const seen = [...grid.querySelectorAll('td[data-changed]')].map((td) => td.getBoundingClientRect()).filter((r) => r.bottom > head && r.top < box.bottom && r.right > side && r.left < box.right);
      const cards = [...(el.parentElement?.querySelectorAll('.sheet-cards > *') ?? [])].map((x) => x.getBoundingClientRect());
      const clear = (top: number, left: number) => {
        if (cards.some((c) => left < c.right && left + size.width > c.left && top < c.bottom && top + size.height > c.top)) return false;
        if (top < head || left < side || top + size.height > box.top + grid.clientHeight || left + size.width > box.left + grid.clientWidth) return false;
        for (let x = left + 4; x <= left + size.width; x += 32) {
          for (const y of [top + 2, top + size.height - 2]) {
            if (document.elementsFromPoint(x, y).find((n) => n.closest('td[data-cell]') && grid.contains(n))?.closest('td')?.textContent?.trim()) return false;
          }
        }
        return true;
      };
      const foot = { top: box.top + grid.clientHeight - size.height - 12, left: Math.max(side + 8, box.left + (grid.clientWidth - size.width) / 2) };
      const under = seen.length ? { top: Math.max(...seen.map((r) => r.bottom)) + 8, left: Math.max(side + 8, Math.min(Math.min(...seen.map((r) => r.left)), box.left + grid.clientWidth - size.width - 8)) } : foot;
      const beside = seen.length ? { top: Math.max(head, Math.min(...seen.map((r) => r.top)) - 4), left: Math.max(...seen.map((r) => r.right)) + 12 } : foot;
      const to = [under, beside].find((p) => clear(p.top, p.left)) ?? foot;
      const from = el.offsetParent?.getBoundingClientRect() ?? box;
      setPlace({ top: to.top - from.top, left: to.left - from.left });
    };
    measure();
    const seen = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(measure);
    seen?.observe(grid);
    seen?.observe(el);
    grid.addEventListener('scroll', measure, { passive: true });
    return () => { seen?.disconnect(); grid.removeEventListener('scroll', measure); };
  }, [grid, at]);
  return <div ref={bar} className="sheet-change" role="status" style={place ?? { visibility: 'hidden' }}>{children}</div>;
}

const NO_SHARE: readonly MenuEntry[] = [];
type GridProps = { sheets: SheetsState; review?: { conversation: string } | null; /** Mobius's turn is still running: its changes are marked as they come, and Keep waits for the end. */ working?: boolean; /** Ask Mobius about the chosen cells, in the card by them (as Ctrl+Shift+J). */ onAsk?: () => void; /** Asks Mobius to change them, in the words given. */ onSay?: (prompt: string) => void; /** Sending the workbook out: the one-row bar's Share. */ share?: readonly MenuEntry[] };
export function SheetGrid(props: GridProps) {
  return <><Grid {...props} /><BookBoxes sheets={props.sheets} /></>;
}
/** The open sheet: a grid of cells, the formula bar above it, and its sheets as tabs below. */
function Grid({ sheets, review, working = false, onAsk, onSay, share = NO_SHARE }: GridProps) {
  const one = useOneBar(), keepOnDesk = useMadeWorld().keep;
  // The whole of the Style card, or what is used most.
  const [allStyle, setAllStyle] = useState(false);
  // With no side bar (docs/design/desk.md) the grid fills the window: the cell and what is in it stand in the bar where
  // there is room, and the sheets and the sums float over the grid's foot.
  const noSide = useNoSide() && one;
  const listAt = useListPlace();
  const fieldInBar = useWideWindow(1160) && noSide;
  const inTheBar = (field: ReactNode) => (fieldInBar ? <ToolbarControls label="Cell" tab={ONE_BAR}><div className="one-bar-field">{field}</div></ToolbarControls> : field);
  const data = sheets.data;
  const place = data ? `${data.workbook}/${data.sheet}` : '';
  const [anchor, setAnchor] = useState<Pos>({ r: 0, c: 0 });
  const [focus, setFocus] = useState<Pos>({ r: 0, c: 0 });
  const [edit, setEdit] = useState<Edit | null>(null);
  /** The edit already put in the cell or given up, so losing the focus does not put it in again. */
  const ended = useRef<Edit | null>(null);
  /** Puts what is being typed in its cell as the sheet goes, as this drawing of the grid has it. */
  const leavingNow = useRef<(() => Promise<void>) | null>(null);
  // Enter after Tabs goes to the next row's cell under the one the Tabs began in, as in Excel, so a table is typed row
  // by row. It holds only while the Tabs follow one another: `at` is the cell the last one led to.
  const tabs = useRef<{ from: number; at: Pos } | null>(null);
  // The reference a click while typing a formula put in, so a drag or another click replaces it.
  const [pick, setPick] = useState<{ start: number; end: number; from: Pos } | null>(null);
  const [fillTo, setFillTo] = useState<Pos | null>(null);
  const [menu, setMenu] = useState<{ x: number; y: number } | null>(null);
  // The chart chosen under the grid (by the cell it is placed at): it brings the Chart tab.
  const [chosenChart, setChosenChart] = useState<string | null>(null);
  // With the Desk on, per sheet and on this device: whether its chart cards are put away, and the sums
  // ticked for the foot. Cards opened over a table that leaves no room for them stay only while the sheet is open.
  const [cardsAway, setCardsAway] = useState(false);
  const [cardsOver, setCardsOver] = useState(false);
  const [sumsPicked, setSumsPicked] = useState<Record<string, boolean>>({});
  useEffect(() => { setCardsAway(place ? readKept<boolean>(CARDS_KEY)[place] === true : false); setCardsOver(false); setSumsPicked((place && readKept<Record<string, boolean>>(SUMS_KEY)[place]) || {}); }, [place]);
  const [gridEl, setGridEl] = useState<HTMLDivElement | null>(null);
  // A short word on what a Data tool did (Remove duplicates), gone after a few seconds.
  const [notice, setNotice] = useState<string | null>(null);
  useEffect(() => { if (!notice) return undefined; const t = window.setTimeout(() => setNotice(null), Math.max(4000, notice.length * 90)); return () => window.clearTimeout(t); }, [notice]);
  // A column's own menu, from the chevron on its letter, as in Numbers.
  const [colMenu, setColMenu] = useState<{ c: number; x: number; y: number } | null>(null);
  // Ctrl+F finds in the sheet from anywhere in the app, not only with the keyboard in the cells.
  const openFindNow = useRef<() => void>(() => undefined);
  useEffect(() => onFindKey(() => document.querySelector('.sheet-page'), () => openFindNow.current()), []);
  // Find in the sheet (Ctrl+F): what is looked for, and which match is current.
  const [finding, setFinding] = useState<{ query: string; at: number } | null>(null);
  const findInput = useRef<HTMLInputElement>(null);
  /** Find and Replace (Ctrl+H): what goes in place of a match, while the Replace field shows. */
  const [replacing, setReplacing] = useState<string | null>(null);
  const [replaced, setReplaced] = useState<string | null>(null);
  const [suggest, setSuggest] = useState(0);
  const [, setTick] = useState(0);
  // What the panel's Glance shows: worked out below for this render (nothing while there is no sheet), sent after it.
  const glance = useRef<GlanceSelection>(null);
  glance.current = null;
  useEffect(() => publishSelection(glance.current));
  useEffect(() => () => publishSelection(null), []);
  const drag = useRef<'select' | 'ref' | 'fill' | null>(null);
  const grid = useRef<HTMLDivElement>(null);
  const cellInput = useRef<HTMLInputElement>(null);
  const barInput = useRef<HTMLInputElement>(null);
  const caretTo = useRef<number | null>(null);
  const clip = useRef<{ tsv: string; cells: string[][]; at: Pos } | null>(null);
  // Undo and redo by sheet, kept while Mobius is open; dropped when the sheet comes back changed by something else.
  const sheetNow = useRef<{ place: string; version: string } | null>(null);
  useEffect(() => {
    if (!place || !data) return undefined;
    SHEET_STEPS.arrived(place, data.version);
    // Made just now, as a whole: that is its first step, whatever a sheet of this name had before.
    const what = broughtHere(place);
    if (what) { Object.assign(SHEET_STEPS.get(place, () => ({ undo: [], redo: [] })), { undo: [{ kind: 'brought', what }], redo: [] }); setTick((t) => t + 1); }
    return () => { const was = sheetNow.current; if (was?.place === place) SHEET_STEPS.left(place, was.version); };
  }, [place]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { if (place && data) sheetNow.current = { place, version: data.version }; }, [place, data?.version]); // eslint-disable-line react-hooks/exhaustive-deps
  const [widths, setWidths] = useState<Record<string, number>>({});
  // The grid and its charts share the body: its width decides whether the charts fit beside the grid.
  const [bodyEl, setBodyEl] = useState<HTMLDivElement | null>(null);
  const [bodyW, setBodyW] = useState(0);
  useEffect(() => {
    if (!bodyEl || typeof ResizeObserver === 'undefined') return undefined;
    const seen = new ResizeObserver(([e]) => { if (e) setBodyW(Math.round(e.contentRect.width)); });
    seen.observe(bodyEl);
    return () => seen.disconnect();
  }, [bodyEl]);
  const [header, setHeader] = useState<boolean | undefined>(undefined);
  const [formats, setFormats] = useState<Record<number, NumberFormat>>({});
  // Excel's AutoFilter: null while off; on, each filtered column lists the values it hides.
  const [filters, setFilters] = useState<Record<number, string[]> | null>(null);
  const [freeze, setFreeze] = useState(false);
  // Data › Protect sheet: its cells can't be changed (by the person or by Mobius) until it is unprotected.
  const [protect, setProtect] = useState(false);
  // Merged blocks (sheets-merge.ts), kept in the workbook's view like the widths.
  const [merges, setMerges] = useState<Range[]>([]);
  const blockAt = useMemo(() => mergeMap(merges), [merges]);
  // Rows with a height of their own (pixels), kept in the workbook's view like the widths.
  const [heights, setHeights] = useState<Record<string, number>>({});
  const [filterPop, setFilterPop] = useState<{ c: number; x: number; y: number } | null>(null);
  // Home › Conditional formatting: the sheet's rules and a form for a new one.
  const [rulesOpen, setRulesOpen] = useState(false);
  const [goalOpen, setGoalOpen] = useState(false);
  const [namesOpen, setNamesOpen] = useState(false);
  /** What is being typed in the Name box (left of ƒx), while it is open. */
  const [nameBox, setNameBox] = useState<string | null>(null);
  /** A named range on another sheet to choose once that sheet is open. */
  const goingTo = useRef<{ sheet: string; range: string } | null>(null);
  // Insert › PivotTable: the dialog, and the new sheet it makes.
  const [pivotOpen, setPivotOpen] = useState(false);
  // Dropdown: the dialog that sets the chosen cells' choices, and the menu a dropdown cell opens to pick one.
  const [pickOpen, setPickOpen] = useState(false);
  const [pickMenu, setPickMenu] = useState<{ r: number; c: number; x: number; y: number } | null>(null);
  const [compareOpen, setCompareOpen] = useState(false);
  const freshName = (base: string) => {
    const taken = new Set(data?.sheets.map((n) => n.toLowerCase()));
    let name = base;
    for (let n = 2; taken.has(name.toLowerCase()); n++) name = `${base} ${n}`;
    return name;
  };
  const makePivot = async (cells: string[][]) => {
    // Its first row is a title and its headings are in the third, so the sheet is told not to take the title for them.
    return sheets.addSheet(freshName('Pivot'), { cells, styles: pivotStyles(cells), view: { header: false } });
  };
  useEffect(() => {
    setFilters(readKept<Record<number, string[]>>(FILTERS_KEY)[place] ?? null);
    setFilterPop(null);
  }, [place]);
  // A sheet that was open before is shown as it was left (doc-places.ts): the cells chosen and how far it was scrolled.
  const shownAs = useRef('');
  const putBack = useRef(false);
  useEffect(() => {
    if (!place || !gridEl) return;
    const kept = viewOf<{ top: number; left: number; anchor: Pos; focus: Pos }>(`sheets:${place}`);
    shownAs.current = place;
    if (!kept) return;
    putBack.current = true;
    setAnchor(kept.anchor);
    setFocus(kept.focus);
    requestAnimationFrame(() => { if (shownAs.current === place) gridEl.scrollTo({ top: kept.top, left: kept.left }); });
  }, [place, gridEl]);
  useEffect(() => {
    if (!place || !gridEl) return undefined;
    const keep = () => { if (shownAs.current === place) noteView(`sheets:${place}`, { top: gridEl.scrollTop, left: gridEl.scrollLeft, anchor, focus }); };
    // Not on the pass that puts a sheet back: that would keep where the last sheet was over the place being put back.
    if (putBack.current) putBack.current = false; else keep();
    gridEl.addEventListener('scroll', keep, { passive: true });
    return () => gridEl.removeEventListener('scroll', keep);
  }, [place, gridEl, anchor, focus]);
  // How the sheet is shown comes from the workbook when it keeps it (so it is the same on every device, for everyone
  // it is shared with, and in Excel); a workbook that keeps none yet shows what this device remembers.
  const viewKey = JSON.stringify(data?.view ?? null);
  const viewNow = useRef<{ place: string; view: SheetView; timer: number | null }>({ place: '', view: {}, timer: null });
  useEffect(() => {
    // A change of one's own on its way to the workbook is not undone by an older copy read meanwhile.
    if (viewNow.current.place === place && viewNow.current.timer !== null) return;
    const kept = JSON.parse(viewKey) as SheetView | null;
    const localWidths = readKept<Record<string, number>>(WIDTHS_KEY)[place];
    const localFormats = readKept<Record<number, NumberFormat>>(FORMATS_KEY)[place];
    const view: SheetView = kept ?? {
      ...(localWidths && Object.keys(localWidths).length ? { widths: localWidths } : {}),
      ...(localFormats && Object.keys(localFormats).length ? { formats: localFormats as SheetView['formats'] } : {}),
      ...(readKept<boolean>(HEADER_KEY)[place] !== undefined ? { header: readKept<boolean>(HEADER_KEY)[place] } : {}),
      ...(readKept<boolean>(FREEZE_KEY)[place] ? { freeze: true } : {}),
    };
    viewNow.current = { place, view, timer: null };
    setWidths(view.widths ?? {});
    setFormats((view.formats ?? {}) as Record<number, NumberFormat>);
    setHeader(view.header);
    setFreeze(view.freeze ?? false);
    setProtect(view.protect ?? false);
    setMerges(parseMerges(view.merges));
    setHeights(view.heights ?? {});
  }, [place, viewKey]);
  /** Keeps a change to how the sheet is shown: with the workbook (a moment later, so dragging a width is one write), and on this device for a core that cannot. */
  const keepView = (patch: SheetView) => {
    const now = viewNow.current;
    if (!data || now.place !== place) return;
    now.view = { ...now.view, ...patch };
    if (!sheets.canView) return;
    if (now.timer !== null) window.clearTimeout(now.timer);
    const { workbook, sheet } = data;
    now.timer = window.setTimeout(() => { now.timer = null; sheets.setView(workbook, sheet, now.view); }, 300);
  };

  const raw = (r: number, c: number) => data?.cells[r]?.[c] ?? '';
  const shown = (r: number, c: number) => values[r]?.[c] ?? '';
  /** A SPARKLINE cell's little chart, drawn from its range's shown numbers (null for any other cell). */
  const sparkAt = (r: number, c: number) => {
    const f = raw(r, c);
    const spark = f.length > 10 && f.charCodeAt(0) === 61 ? sparklineOf(f) : null;
    if (!spark || isError(shown(r, c))) return null;
    const { r0, c0, r1, c1 } = spark.range;
    const nums: (number | null)[] = [];
    for (let y = r0; y <= r1; y++) for (let x = c0; x <= c1; x++) nums.push(numberIn(shown(y, x)));
    const shape = sparkShape(nums, spark.kind, 100, 20);
    return (
      <svg className="sheet-spark" viewBox="-1 -1 102 22" preserveAspectRatio="none" role="img" aria-label={`${spark.kind === 'winloss' ? 'Win/loss' : spark.kind === 'column' ? 'Column' : 'Line'} sparkline of ${rangeName(spark.range)}`}>
        {shape.line && <path d={shape.line} />}
        {shape.bars?.map((b, i) => <rect key={i} x={b.x} y={b.y} width={b.w} height={b.h} data-low={b.low || undefined} />)}
      </svg>
    );
  };
  // What a cell shows in its column's number format; copying and sums still use the plain value.
  // Automatic columns group their thousands (48,000), except a column of years.
  const { used, headerOn, footerAt, filterTo, hidden, fitted, numberHead, groupedCols, errorCount, paints } = useSheetSums(data, { header, formats, filters });
  // Subtotals count only the rows in view; what the filter itself looks at stays the sheet's own.
  const values = useFiltered(data, hidden);
  const display = (r: number, c: number) => cellShown(raw(r, c), shown(r, c), formats[c], groupedCols.has(c));
  // A selection takes in whole every merged block it touches.
  const sel = grow(rangeOf(anchor, focus), merges);
  const select = (a: Pos, b: Pos = a) => { setAnchor(a); setFocus(b); };
  useEffect(() => {
    const show = (e: Event) => { const at = parseRange((e as CustomEvent<string>).detail); if (at) select({ r: at.r0, c: at.c0 }); };
    window.addEventListener(SHOW_COMMENTED, show);
    return () => window.removeEventListener(SHOW_COMMENTED, show);
  }, []);
  const height = Math.max(40, used.rows + 20, focus.r + 10, fillTo ? fillTo.r + 5 : 0);
  // The header stays put at the top, and the chosen cell and the one being typed in are there wherever the view is.
  const rows = useRowsToDraw(gridEl, height, heights, hidden, [...(headerOn ? [0] : []), focus.r, sel.r1, ...(edit ? [edit.at.r] : [])], merges);
  // Words still being typed go in their cell on every way out: another app, sheet or workbook, the tab closed, Mobius
  // quitting. The grid is then taken away without its editor losing the focus first, so nothing else would commit them.
  const leave = useRef<(() => Promise<void>) | null>(null);
  leavingNow.current = null;
  useLayoutEffect(() => { leave.current = leavingNow.current; });
  useLayoutEffect(() => () => { if (sheets.nowAt(place) === place) void leave.current?.(); }, [place]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => saveBeforeQuit(async () => { await leave.current?.(); }), []);
  useEffect(() => saveTypedOnHandBack(async () => { await leave.current?.(); }), []);
  // Another sheet opens on its first cell; this one with another name stays where it is, with what is being typed in it.
  const shownPlace = useRef(place);
  useEffect(() => {
    const was = shownPlace.current;
    shownPlace.current = place;
    if (was && was !== place && sheets.nowAt(was) === place) return;
    select({ r: 0, c: 0 }); setEdit(null); setPick(null); setFinding((f) => (f ? { ...f, at: 0 } : f));
  }, [place]); // eslint-disable-line react-hooks/exhaustive-deps
  // Words that couldn't be put in their cell are there again, still being typed.
  const [notPutIn, setNotPutIn] = useState(0);
  useEffect(() => {
    const kept = place && !edit ? readKept<Edit>(TYPING_KEY)[place] : undefined;
    if (!kept) return;
    writeKept(TYPING_KEY, place, undefined);
    select(kept.at);
    setEdit({ ...kept, where: 'cell' });
  }, [place, notPutIn, edit === null]); // eslint-disable-line react-hooks/exhaustive-deps
  // A workbook just made takes the keyboard, once the menu or button it was made from has let go of it.
  useEffect(() => {
    if (!data || sheets.justMade.current !== data.workbook) return undefined;
    const t = window.setTimeout(() => { sheets.justMade.current = null; grid.current?.focus(); }, 60);
    return () => window.clearTimeout(t);
  }, [data?.workbook]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    const go = goingTo.current;
    const g = go && go.sheet === data?.sheet ? parseRange(go.range) : null;
    if (g) { goingTo.current = null; select({ r: g.r0, c: g.c0 }, { r: g.r1, c: g.c1 }); }
  }, [data?.workbook, data?.sheet]); // eslint-disable-line react-hooks/exhaustive-deps
  // Or the cells a widget keeps, when it was opened from there.
  useEffect(() => {
    const land = () => {
      const at = place && gridEl ? takeCells(place) : null, g = at ? parseRange(at) : null; if (!g) return;
      select({ r: g.r0, c: g.c0 }, { r: g.r1, c: g.c1 });
      // After the sheet is put back where it was last scrolled to (above).
      requestAnimationFrame(() => requestAnimationFrame(() => grid.current?.querySelector(`[data-cell="${g.r0}:${g.c0}"]`)?.scrollIntoView({ block: 'center', inline: 'nearest' })));
    };
    land();
    return onCellsAsked(land);
  }, [place, gridEl]);
  useEffect(() => { if (edit?.where === 'cell') cellInput.current?.focus(); }, [edit?.where, edit?.at.r, edit?.at.c]); // eslint-disable-line react-hooks/exhaustive-deps
  // After a reference or a function is put in, the caret goes after it.
  useLayoutEffect(() => {
    if (caretTo.current === null) return;
    const input = edit?.where === 'bar' ? barInput.current : cellInput.current;
    input?.setSelectionRange(caretTo.current, caretTo.current);
    caretTo.current = null;
  });
  // The cell that moves stays in view. Picking a whole row or column keeps the focus on its first cell, so the view stays put.
  // What Mobius just wrote comes in row by row, as far as it is in view; its charts grow with it (Chart's `news`).
  useLayoutEffect(() => {
    const box = grid.current?.getBoundingClientRect();
    if (!sheets.news || !box) return;
    const rows = new Map<string, Element[]>();
    for (const td of grid.current!.querySelectorAll<HTMLElement>('td[data-cell]')) {
      const key = td.dataset.cell!;
      if (!sheets.news.cells.has(key) || !td.hasChildNodes()) continue;
      const at = td.getBoundingClientRect();
      if (at.bottom < box.top || at.top > box.bottom) continue;
      const r = key.split(':')[0]!;
      rows.set(r, [...(rows.get(r) ?? []), td]);
    }
    arrive([...rows.values()], 'cell');
  }, [sheets.news]);
  useEffect(() => { grid.current?.querySelector<HTMLElement>(`[data-cell="${focus.r}:${focus.c}"]`)?.scrollIntoView({ block: 'nearest', inline: 'nearest' }); }, [focus]);
  useEffect(() => {
    const up = () => {
      if (drag.current === 'fill') finishFill();
      drag.current = null;
    };
    window.addEventListener('mouseup', up);
    return () => window.removeEventListener('mouseup', up);
  });

  // What the agent's last turn changed in this sheet, marked until kept or discarded.
  const [changed, setChanged] = useState<Set<string>>(new Set());
  // The same in words, with the Desk on (sheets-says.ts).
  const [did, setDid] = useState<ChangeSays | null>(null);
  const [kept, setKept] = useState(false);
  const file = data ? `sheets/${data.workbook}/${data.sheet}.csv` : null;
  useEffect(() => {
    let live = true;
    const check = async () => {
      if (!review) { setKept(false); return; }
      const last = await window.mobius.changes?.lastTurn(review.conversation).catch(() => null);
      const id = last && 'checkpoint' in last ? turnId(review.conversation, last.checkpoint) : null;
      if (live) setKept(id !== null && keptTurns('sheets').includes(id));
    };
    void check();
    window.addEventListener(KEPT_EVENT, check);
    return () => { live = false; window.removeEventListener(KEPT_EVENT, check); };
    // Checked again when the sheet changes: a new turn's change is not kept yet.
  }, [review?.conversation, file, data?.version]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    if (!review || kept || !file || !data) { setChanged(new Set()); setDid(null); return; }
    const every = () => setChanged(new Set(data.cells.flatMap((row, r) => row.map((t, c) => (t ? `${r}:${c}` : '')).filter(Boolean))));
    let live = true;
    const stop = readBefore(review.conversation, file, (text) => {
      void readAfter(review.conversation, file).then((after) => {
        if (!live) return;
        setDid(changeSays(text === null ? null : parseCsv(text), after === null ? data.cells : parseCsv(after), headerOn));
        // Cells typed since the turn ended are the person's own.
        if (after !== null) setChanged(new Set(stillChanged(parseCsv(text ?? ''), parseCsv(after), data.cells).map((c) => `${c.row}:${c.col}`)));
        else if (text === null) every();
        else setChanged(changedCells(parseCsv(text), data.cells));
      });
    }, every);
    return () => { live = false; stop(); };
  }, [review?.conversation, kept, file, data?.version]); // eslint-disable-line react-hooks/exhaustive-deps
  // Charts Mobius added or changed in that turn are dashed until kept, like its cells.
  const [newCharts, setNewCharts] = useState<Set<string>>(new Set());
  const chartsWere = useRef<SheetChart[]>([]);
  const chartKey = (c: { kind: string; range: string; at: string; title?: string | undefined }) => `${c.kind}|${c.range}|${c.at}|${c.title ?? ''}`;
  useEffect(() => {
    const charts = data?.charts ?? [];
    if (!review || kept || !data || charts.length === 0) { setNewCharts(new Set()); return; }
    return readBefore(review.conversation, `sheets/${data.workbook}/.charts.json`, (text) => {
      let before: SheetChart[] = [];
      try { before = text ? JSON.parse(text) : []; } catch { before = []; }
      chartsWere.current = before.filter((c) => c.sheet === undefined || c.sheet === data.sheet);
      const old = new Set(chartsWere.current.map(chartKey));
      setNewCharts(new Set(charts.map(chartKey).filter((k) => !old.has(k))));
    });
  }, [review?.conversation, kept, data?.workbook, data?.sheet, data?.version]); // eslint-disable-line react-hooks/exhaustive-deps
  const keepAll = async () => {
    if (!review) return;
    const id = await turnShown(review.conversation, 'sheets');
    if (id) keepTurn(id, 'sheets');
    setKept(true);
  };
  const discardAll = async () => {
    if (!review || !file || !data) return undefined;
    const cannot = (why: string) => { setNotice(why); return why; };
    // A chart it made goes, and one it changed is as it was.
    if (newCharts.size > 0) {
      const back = (data.charts ?? []).filter((c) => newCharts.has(chartKey(c))).map((c) => { const was = chartsWere.current.find((x) => x.at === c.at); return was ? { at: was.at, kind: was.kind, range: was.range, ...(was.title ? { title: was.title } : {}) } : { at: c.at, remove: true as const }; });
      if (!await sheets.setCharts(back)) return cannot('The chart could not be put back. Try once more.');
      setNewCharts(new Set());
      if (changed.size === 0) return undefined;
    }
    const after = await readAfter(review.conversation, file);
    const left = after === null ? null : parseCsv(after);
    if (left && changedCells(left, data.cells).size > 0) {
      // Typed in since: only Mobius's cells go back.
      const was = await window.mobius.changes.before(review.conversation, file).catch(() => null);
      if (!was || !was.ok) return cannot('This sheet could not be put back. Try once more.');
      if (was.text === null) return cannot('You changed this sheet after Mobius made it, so it stays.');
      const cells = cellsBack(parseCsv(was.text), left, data.cells);
      if (!cells) return cannot('Rows or columns moved since Mobius’s change, so it can’t be taken out on its own. Nothing was changed.');
      await apply(cells);
      return undefined;
    }
    const result = await window.mobius.changes.undoFile(review.conversation, file).catch(() => null);
    if (!result || !result.ok) return cannot(result ? result.error : 'This sheet could not be put back. Try once more.');
    setChanged(new Set());
    await sheets.reload();
    return undefined;
  };

  // Undo from the app's menus as well as the keys.
  // Also after a tool from the bar, whose button keeps the focus.
  useUndoKeys('.sheet-page', () => { if (!edit && data) void undo(); }, () => { if (!edit && data) void redo(); });
  // Print or save as PDF (File menu, Ctrl+P): the sheet's used cells as a plain table, each page with the header row.
  // Save to PDFs (File menu) lays the same table out and keeps it in the PDF app instead of printing it.
  const [printing, setPrinting] = useState<false | 'print' | 'pdf' | 'email'>(false);
  useEffect(() => onCommand('print', () => { if (data) setPrinting('print'); }));
  useEffect(() => onCommand('save-pdf', () => { if (data) setPrinting('pdf'); }));
  useEffect(() => onCommand('email-pdf', () => { if (data) setPrinting('email'); }));
  useEffect(() => {
    const onKey = (e: globalThis.KeyboardEvent) => { if ((e.ctrlKey || e.metaKey) && !e.shiftKey && !e.altKey && e.key.toLowerCase() === 'p' && data && document.querySelector('.sheet-page')) { e.preventDefault(); setPrinting('print'); } };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  });
  useEffect(() => {
    if (!printing) return undefined;
    const name = data ? (data.sheet && data.sheet !== 'Sheet 1' ? `${data.workbook} - ${data.sheet}` : data.workbook) : 'Workbook';
    const t = window.setTimeout(() => {
      if (printing !== 'print') { void saveToPdfs(name, setNotice, printing === 'email').finally(() => setPrinting(false)); return; }
      window.print(); setPrinting(false);
    }, 150);
    return () => window.clearTimeout(t);
  }, [printing]); // eslint-disable-line react-hooks/exhaustive-deps

  if (!data && !sheets.settled && sheets.available) {
    const bars = ['46%', '38%', '52%', '30%', '44%', '36%'];
    return (
      <section className="sheet-page" aria-label="Sheet" aria-busy="true">
        <div className="sheet-loading" aria-hidden="true">{bars.map((w, i) => <span key={i} style={{ ['--w' as string]: w }} />)}</div>
      </section>
    );
  }
  if (!data) {
    return (
      <section className="sheet-page empty" aria-label="Sheet">
        <EmptyState app="sheets" label="No workbook open" title={sheets.workbooks.length ? 'No workbook open' : 'No workbooks yet'} line={`Choose one ${listAt}, or start a new one.`} action={{ label: 'New workbook', run: () => void sheets.createWorkbook('Workbook') }}
          starts={SHEET_STARTS.map((s) => ({ id: s.id, name: s.name, preview: <SheetPreview cells={s.cells} />, run: () => void sheets.startWorkbook(s) }))} />
      </section>
    );
  }

  const colWidth = (c: number) => widths[c] ?? fitted[c] ?? COL_W;
  // Charts sit beside the grid only when every used column still shows whole beside them (to E, where Stands out
  // goes); the chart column gives up width first, down to 220px, and below that the charts go under the grid.
  const gridNeeds = 44 + Array.from({ length: used.cols }, (_, c) => colWidth(c)).reduce((x, y) => x + y, 0) + 16;
  const chartW = Math.min(320, bodyW - gridNeeds);
  const chartsBeside = bodyW > 0 && chartW >= 220;
  // With the Desk on they are cards over the empty columns, and wait at the foot where the table leaves none.
  const chartCount = data.charts?.length ?? 0;
  const cardRoom = bodyW - gridNeeds - 32;
  const cardsFit = cardRoom >= 300;
  const cardW = Math.min(440, cardsFit ? cardRoom : bodyW - 48);
  const cards = noSide && chartCount > 0 && bodyW > 0 && (cardsFit ? !cardsAway : cardsOver);
  const showCards = (show: boolean) => { if (!cardsFit) { setCardsOver(show); return; } setCardsAway(!show); writeKept(CARDS_KEY, place, show ? undefined : true); };
  // The columns run to the page's edge, whatever its width, so the sheet never stops short of a blank strip.
  const roomForCells = bodyW - 44 - (!noSide && chartsBeside && chartCount > 0 ? chartW : 0);
  let width = Math.min(52, Math.max(10, used.cols + 3, focus.c + 2, fillTo ? fillTo.c + 2 : 0));
  for (let filled = Array.from({ length: width }, (_, c) => colWidth(c)).reduce((x, y) => x + y, 0); width < 52 && filled < roomForCells; width++) filled += colWidth(width);
  const steps = SHEET_STEPS.get(place, () => ({ undo: [], redo: [] }));

  // ---------- Changing cells, with undo ----------
  /** Whether a cell can be changed: any on a sheet that is not protected, else those left open. */
  const isOpen = (r: number, c: number) => !protect || data.styles?.[cellName(r, c)]?.open === true;
  /** True (and says why) when the sheet is protected, so a change is not made; given cells, only when one of them is not open. */
  const locked = (cells?: readonly Pos[]) => {
    const at = cells?.find((p) => !isOpen(p.r, p.c));
    if (!protect || (cells && !at)) return false;
    setNotice(at && nextOpen(data.styles, at) ? `This sheet is protected, and ${cellName(at.r, at.c)} is not one of the cells left open.` : 'This sheet is protected. Turn Protect sheet off to change its cells.');
    return true;
  };
  const cellsOf = (changes: readonly Change[]) => changes.map((ch) => ({ r: ch.row, c: ch.col }));
  /** What a step went over that was changed somewhere else is kept with it, and said. */
  const theirs = (step: Step & { kind: 'cells' }, back: boolean) => (e: SheetElse) => { const said = holdTheirs(steps, step, back, e); if (said) setNotice(said); setTick((t) => t + 1); };
  /** Makes the changes; false when they couldn't be made. */
  const apply = async (changes: Change[], record = true): Promise<boolean> => {
    const real = changes.filter((ch) => ch.text !== raw(ch.row, ch.col));
    if (locked(cellsOf(real))) return false;
    if (real.length === 0) return true;
    const step: Step & { kind: 'cells' } = { kind: 'cells', before: real.map((ch) => ({ ...ch, text: raw(ch.row, ch.col) })), after: real };
    if (record) {
      steps.undo.push(step);
      steps.redo = [];
      setTick((t) => t + 1);
    }
    const made = await sheets.set(real, place, record ? theirs(step, false) : undefined).catch(() => false);
    if (!made && record && steps.undo.includes(step)) { steps.undo.splice(steps.undo.indexOf(step), 1); setTick((t) => t + 1); }
    return made;
  };
  // Merged blocks, row heights and column widths move with the rows and columns around them.
  const shiftView = (what: 'row' | 'column', at: number, insert: boolean) => {
    const nextMerges = shiftMerges(merges, what, at, insert);
    setMerges(nextMerges);
    const patch: SheetView = { merges: nextMerges.length ? mergeNames(nextMerges) : undefined };
    if (what === 'row') {
      const next = shiftSizes(heights, at, insert);
      setHeights(next);
      patch.heights = Object.keys(next).length ? next : undefined;
    } else {
      const next = shiftSizes(widths, at, insert);
      setWidths(next);
      writeKept(WIDTHS_KEY, place, next);
      patch.widths = next;
      // The filter stays with its columns; one on a column taken out goes with it.
      if (filters) keepFilters(shiftFormats(filters, at, insert));
    }
    keepView(patch);
  };
  const shiftAt = async (what: 'row' | 'column', at: number, insert: boolean, record = true) => {
    if (locked()) return;
    const held: Change[] = [];
    if (!insert) {
      if (what === 'row') (data.cells[at] ?? []).forEach((text, col) => { if (text) held.push({ row: at, col, text }); });
      else data.cells.forEach((row, r) => { const text = row[at] ?? ''; if (text) held.push({ row: r, col: at, text }); });
    }
    const step: Step = { kind: 'shift', what, at, insert, held };
    if (record) { steps.undo.push(step); steps.redo = []; setTick((t) => t + 1); }
    if (what === 'column') keepFormats(shiftFormats(formats, at, insert));
    shiftView(what, at, insert);
    step.lost = await sheets.shift(what, at, insert);
  };
  const run = async (step: Exclude<Step, { kind: 'brought' }>, back: boolean) => {
    if (step.kind === 'cells') { await sheets.set(back ? step.before : step.after, undefined, theirs(step, back)); return; }
    if (step.kind === 'styles') { await sheets.setStyles(back ? step.before : step.after); return; }
    const insert = back ? !step.insert : step.insert;
    shiftView(step.what, step.at, insert);
    const lost = await sheets.shift(step.what, step.at, insert, insert ? step.lost : undefined);
    if (!insert) step.lost = lost;
    if (insert && step.held.length) await sheets.set(step.held);
  };
  /** The cells a step changes, when that is all it does: on a protected sheet it can be undone where they are open. */
  const stepCells = (step: Step | undefined) => (step?.kind === 'cells' ? cellsOf(step.before) : undefined);
  async function undo() {
    if (locked(stepCells(steps.undo.at(-1)))) return;
    const step = steps.undo.pop();
    if (!step) return;
    // The sheet itself, from another app: it goes, and Redo with it. Changed since by someone else, it stays.
    if (step.kind === 'brought') {
      setTick((t) => t + 1);
      if (await sheets.takeOut(step.what)) steps.redo = [];
      return;
    }
    steps.redo.push(step);
    setTick((t) => t + 1);
    await run(step, true);
  }
  async function redo() {
    if (locked(stepCells(steps.redo.at(-1)))) return;
    const step = steps.redo.pop();
    if (!step || step.kind === 'brought') return;
    steps.undo.push(step);
    setTick((t) => t + 1);
    await run(step, false);
  }

  /** Home › Font on the chosen cells: one step to undo. */
  const styleCells = async (change: StyleChange) => {
    if (locked()) return;
    const before = data.styles ?? {};
    const after = restyle(before, sel, change);
    if (!after) { setNotice(`Styles go on at most ${MAX_STYLED.toLocaleString()} cells at once: choose fewer.`); return; }
    if (JSON.stringify(after) === JSON.stringify(before)) return;
    steps.undo.push({ kind: 'styles', before, after }); steps.redo = []; setTick((t) => t + 1);
    await sheets.setStyles(after);
  };

  /** Home › Format as Table: the chosen cells (or, on one cell, the filled block round it) styled as a table. */
  const formatAsTable = async (tone: RuleTone) => {
    if (locked()) return;
    const one = sel.r0 === sel.r1 && sel.c0 === sel.c1;
    const g = one ? regionAround(data.values, sel.r0, sel.c0) : sel;
    if (!g || g.r1 <= g.r0) { setNotice('Choose the table’s cells first, its header row at the top.'); return; }
    const before = data.styles ?? {};
    const after = tableStyles(before, g, tone);
    if (!after) { setNotice(`Styles go on at most ${MAX_STYLED.toLocaleString()} cells at once: choose fewer.`); return; }
    if (one) select({ r: g.r0, c: g.c0 }, { r: g.r1, c: g.c1 });
    steps.undo.push({ kind: 'styles', before, after }); steps.redo = []; setTick((t) => t + 1);
    await sheets.setStyles(after);
  };

  // ---------- Typing ----------
  const startEdit = (text: string, where: 'cell' | 'bar' = 'cell') => {
    if (locked([focus])) return;
    setEdit({ at: focus, text, where, caret: text.length });
    setPick(null);
    setSuggest(0);
    if (focus.r !== anchor.r || focus.c !== anchor.c) setAnchor(focus);
  };
  const tabbed = (from: Pos, to: Pos, back: boolean) => {
    const was = tabs.current;
    const on = was !== null && was.at.r === from.r && was.at.c === from.c;
    tabs.current = to.r === from.r ? { from: Math.min(on ? was.from : from.c, back ? to.c : from.c), at: to } : null;
    return to;
  };
  const enterFrom = (at: Pos) => {
    const was = tabs.current;
    tabs.current = null;
    return was && was.at.r === at.r && was.at.c === at.c ? was.from : at.c;
  };
  /** Puts what was typed in its cell; what couldn't be written is kept, to be typed on. */
  const putIn = async (typing: Edit) => {
    if (await apply([{ row: typing.at.r, col: typing.at.c, text: closeFormula(typing.text) }])) return;
    writeKept(TYPING_KEY, sheets.nowAt(place), typing);
    setNotPutIn((n) => n + 1);
  };
  /** The sheet was protected while this was typed: it can't go in, and stays being typed. */
  const refused = ({ at, text }: Edit) => closeFormula(text) !== raw(at.r, at.c) && !isOpen(at.r, at.c);
  // Going back to the grid takes the focus from the editor, whose blur would commit the same edit a second time.
  const commit = (then: Pos | null) => {
    if (!edit || ended.current === edit) return;
    if (refused(edit)) { locked([edit.at]); return; }
    ended.current = edit;
    setEdit(null);
    setPick(null);
    void putIn(edit);
    if (then) select(then);
    grid.current?.focus();
  };
  leavingNow.current = async () => {
    if (!edit || ended.current === edit) return;
    ended.current = edit;
    setEdit(null);
    setPick(null);
    await putIn(edit);
  };
  const cancel = () => { ended.current = edit; setEdit(null); setPick(null); grid.current?.focus(); };
  const typed = (text: string, caret: number) => { setEdit((e) => (e ? { ...e, text, caret } : e)); setPick(null); setSuggest(0); };
  const fnTyping = edit ? typingFunction(edit.text, edit.caret) : null;
  const fnMatches = fnTyping ? FUNCTIONS.filter((f) => f.name.startsWith(fnTyping.word.toUpperCase())) : [];
  const fnHint = edit && !fnMatches.length ? functionAround(edit.text, edit.caret) : null;
  const putFunction = (name: string) => {
    if (!edit || !fnTyping) return;
    const text = `${edit.text.slice(0, fnTyping.start)}${name}(${edit.text.slice(edit.caret)}`;
    const caret = fnTyping.start + name.length + 1;
    caretTo.current = caret;
    setEdit({ ...edit, text, caret });
    setSuggest(0);
  };
  const putRef = (from: Pos, to: Pos) => {
    if (!edit) return;
    const name = rangeName(rangeOf(from, to));
    const start = pick ? pick.start : edit.caret;
    const end = pick ? pick.end : edit.caret;
    const text = edit.text.slice(0, start) + name + edit.text.slice(end);
    caretTo.current = start + name.length;
    setEdit({ ...edit, text, caret: start + name.length });
    setPick({ start, end: start + name.length, from });
  };
  const canPick = () => edit !== null && (wantsRef(edit.text, edit.caret) || (pick !== null && edit.caret === pick.end));
  const onEditorKey = (e: KeyboardEvent<HTMLInputElement>) => {
    // Ctrl+Tab is the next tab's, as everywhere in Mobius.
    if (e.key === 'Tab' && (e.ctrlKey || e.metaKey)) return;
    if (fnMatches.length) {
      if (e.key === 'ArrowDown') { setSuggest((i) => (i + 1) % fnMatches.length); e.preventDefault(); return; }
      if (e.key === 'ArrowUp') { setSuggest((i) => (i - 1 + fnMatches.length) % fnMatches.length); e.preventDefault(); return; }
      if (e.key === 'Tab' || (e.key === 'Enter' && fnTyping && fnTyping.word.length > 0 && fnMatches.length > 0 && fnMatches[0]!.name !== fnTyping.word.toUpperCase())) { putFunction(fnMatches[suggest % fnMatches.length]!.name); e.preventDefault(); return; }
    }
    if (!edit) return;
    if (e.key === 'Enter') { commit({ r: Math.max(0, edit.at.r + (e.shiftKey ? -1 : 1)), c: e.shiftKey ? edit.at.c : enterFrom(edit.at) }); e.preventDefault(); } else if (e.key === 'Tab') { commit(tabbed(edit.at, (protect && nextOpen(data.styles, edit.at, e.shiftKey)) || { r: edit.at.r, c: Math.max(0, edit.at.c + (e.shiftKey ? -1 : 1)) }, e.shiftKey)); e.preventDefault(); } else if (e.key === 'Escape') { cancel(); e.preventDefault(); }
  };
  const caretOf = (el: HTMLInputElement) => el.selectionStart ?? el.value.length;

  // ---------- Selecting, filling and clipboard ----------
  const valuesIn = (g: Range) => {
    const out: string[] = [];
    for (let r = g.r0; r <= g.r1; r++) if (!hidden.has(r)) for (let c = g.c0; c <= g.c1; c++) out.push(shown(r, c));
    return out;
  };
  const block = (g: Range, of: (r: number, c: number) => string) => Array.from({ length: g.r1 - g.r0 + 1 }, (_, i) => Array.from({ length: g.c1 - g.c0 + 1 }, (_, j) => of(g.r0 + i, g.c0 + j)));
  const clearRange = (g: Range) => {
    const out: Change[] = [];
    // Rows a filter hides are not what the person sees chosen, so they are left as they are.
    for (let r = g.r0; r <= g.r1; r++) if (!hidden.has(r)) for (let c = g.c0; c <= g.c1; c++) if (raw(r, c)) out.push({ row: r, col: c, text: '' });
    void apply(out);
  };
  /** The picked cells, or the whole sheet with one cell picked, as a table for another app ("Use in…"). */
  const handOver = (whole: boolean) => {
    const g = whole || (sel.r0 === sel.r1 && sel.c0 === sel.c1) ? { r0: 0, c0: 0, r1: used.rows - 1, c1: used.cols - 1 } : { ...sel, r1: Math.min(sel.r1, used.rows - 1), c1: Math.min(sel.c1, used.cols - 1) };
    const inView = (of: (r: number, c: number) => string) => block(g, of).filter((_, i) => !hidden.has(g.r0 + i));
    const table = tableOf(inView(display), headerOn && g.r0 === 0, inView(shown));
    return { from: { title: data.sheet === 'Sheet 1' ? data.workbook : data.sheet, path: `sheets/${data.workbook}/${data.sheet}.csv` }, table: () => Promise.resolve(table) };
  };
  const copyRange = (g: Range, e?: ClipboardEvent<HTMLDivElement>) => {
    // Only the rows in view are copied; with some left out, formulas would look at the wrong rows, so what they came to is.
    const inView = (rows: string[][]) => rows.filter((_, i) => !hidden.has(g.r0 + i));
    const values = inView(block(g, shown));
    const tsv = toTsv(values);
    // One number remembers its cell for a document it is pasted into (number-source.ts).
    copiedNumber(display(g.r0, g.c0), g.r0 === g.r1 && g.c0 === g.c1 && isFigure(shown(g.r0, g.c0)) ? { path: `sheets/${data.workbook}/${data.sheet}.csv`, at: cellName(g.r0, g.c0) } : null);
    clip.current = { tsv, cells: values.length < g.r1 - g.r0 + 1 ? values : block(g, raw), at: { r: g.r0, c: g.c0 } };
    if (e) {
      e.clipboardData.setData('text/plain', tsv);
      // The first row is headings where the sheet says so, or where each of its words is bold.
      const look = (r: number, c: number) => data.styles?.[cellName(r, c)];
      const cols = Array.from({ length: g.c1 - g.c0 + 1 }, (_, i) => g.c0 + i);
      const first = cols.filter((c) => shown(g.r0, c));
      const heads = g.r1 > g.r0 && ((headerOn && g.r0 === 0) || (first.length > 1 && first.every((c) => look(g.r0, c)?.b)));
      const rows = Array.from({ length: g.r1 - g.r0 + 1 }, (_, i) => g.r0 + i).filter((r) => !hidden.has(r));
      e.clipboardData.setData('text/html', toTableHtml(rows.map((r) => cols.map((c) => ({
        text: display(r, c), head: heads && r === g.r0, look: look(r, c), right: isFigure(shown(r, c)) || (r === 0 && numberHead[c]),
      })))));
      e.preventDefault();
    } else void navigator.clipboard?.writeText(tsv).catch(() => {});
  };
  const pasteText = (text: string) => {
    const at = { r: sel.r0, c: sel.c0 };
    const mine = clip.current && clip.current.tsv === text.replace(/\r\n?/g, '\n').replace(/\n$/, '') ? clip.current : null;
    let changes: Change[];
    if (mine) changes = mine.cells.flatMap((row, i) => row.map((t, j) => ({ row: at.r + i, col: at.c + j, text: shiftFormula(t, at.r - mine.at.r, at.c - mine.at.c) })));
    else changes = pasted(text, at.r, at.c);
    // One value pasted over a block fills the block.
    if (changes.length === 1 && rangeSize(sel) > 1) {
      const one = changes[0]!;
      changes = [];
      for (let r = sel.r0; r <= sel.r1; r++) for (let c = sel.c0; c <= sel.c1; c++) changes.push({ row: r, col: c, text: shiftFormula(one.text, r - at.r, c - at.c) });
    }
    void apply(changes);
    const last = changes.reduce((m, ch) => ({ r: Math.max(m.r, ch.row), c: Math.max(m.c, ch.col) }), at);
    select(at, last);
  };
  /** Ctrl+D and Ctrl+R: the first row (or column) of the block copied over the rest, references moving along. */
  const fillOver = (along: 'down' | 'right') => {
    const g = along === 'down' && sel.r0 === sel.r1 ? { ...sel, r0: Math.max(0, sel.r0 - 1) } : along === 'right' && sel.c0 === sel.c1 ? { ...sel, c0: Math.max(0, sel.c0 - 1) } : sel;
    const out: Change[] = [];
    for (let r = g.r0; r <= g.r1; r++) {
      for (let c = g.c0; c <= g.c1; c++) {
        if (along === 'down' && r > g.r0) out.push({ row: r, col: c, text: shiftFormula(raw(g.r0, c), r - g.r0, 0) });
        if (along === 'right' && c > g.c0) out.push({ row: r, col: c, text: shiftFormula(raw(r, g.c0), 0, c - g.c0) });
      }
    }
    void apply(out);
  };
  const fillReach = (p: Pos): Pos | null => {
    const down = p.r - sel.r1;
    const right = p.c - sel.c1;
    if (down <= 0 && right <= 0) return null;
    return down >= right ? { r: p.r, c: sel.c1 } : { r: sel.r1, c: p.c };
  };
  function finishFill() {
    const to = fillTo;
    setFillTo(null);
    if (!to) return;
    const out: Change[] = [];
    if (to.r > sel.r1) {
      for (let c = sel.c0; c <= sel.c1; c++) {
        const seed = Array.from({ length: sel.r1 - sel.r0 + 1 }, (_, i) => raw(sel.r0 + i, c));
        fillSeries(seed, to.r - sel.r1, 'down').forEach((text, i) => out.push({ row: sel.r1 + 1 + i, col: c, text }));
      }
    } else {
      for (let r = sel.r0; r <= sel.r1; r++) {
        const seed = Array.from({ length: sel.c1 - sel.c0 + 1 }, (_, i) => raw(r, sel.c0 + i));
        fillSeries(seed, to.c - sel.c1, 'right').forEach((text, i) => out.push({ row: r, col: sel.c1 + 1 + i, text }));
      }
    }
    void apply(out);
    setFocus(to.r > sel.r1 ? { r: to.r, c: sel.c1 } : { r: sel.r1, c: to.c });
  }
  const dataEnd = () => ({ r: Math.max(0, used.rows - 1), c: Math.max(0, used.cols - 1) });
  const sortBy = (col: number, ascending: boolean) => {
    const r0 = headerOn ? 1 : 0;
    const r1 = Math.max(r0, used.rows - (hasFooter(data.cells) ? 2 : 1));
    // A block of rows picked sorts just those; otherwise every row under the header.
    // A whole column picked (from its letter) sorts every row, keeping the header and the total row where they are.
    const block = rangeSize(sel) > 1 && sel.r1 > sel.r0 && !(sel.r0 <= r0 && sel.r1 >= r1);
    const rows = block ? { r0: Math.max(sel.r0, r0), r1: Math.min(sel.r1, r1) } : { r0, r1 };
    void apply(sortedRows(data.cells, data.values, rows.r0, rows.r1, col, ascending));
  };
  const quick = (fn: keyof typeof SUBTOTAL_OF) => {
    const t = quickTarget(data.cells, data.values, sel);
    if (!t) return;
    void apply([{ row: t.at.r, col: t.at.c, text: hidden.size ? `=SUBTOTAL(${SUBTOTAL_OF[fn]},${rangeName(t.over)})` : `=${fn}(${rangeName(t.over)})` }]);
    select(t.at);
  };
  const keepFormats = (next: Record<number, NumberFormat>) => { setFormats(next); writeKept(FORMATS_KEY, place, Object.keys(next).length ? next : undefined); keepView({ formats: next as SheetView['formats'] }); };
  const setFormat = (c0: number, c1: number, format: NumberFormat) => {
    const next = { ...formats };
    for (let c = c0; c <= c1; c++) { if (format === 'auto') delete next[c]; else next[c] = format; }
    keepFormats(next);
  };
  const setHeaderRow = (on: boolean) => { setHeader(on); writeKept(HEADER_KEY, place, on); keepView({ header: on }); };
  const keepFilters = (next: Record<number, string[]> | null) => { setFilters(next); writeKept(FILTERS_KEY, place, next ?? undefined); };
  /** Filter on or off (Ctrl+Shift+L), as Excel: it works from the header row, so turning it on makes the first row one. */
  const toggleFilter = () => {
    if (filters) { keepFilters(null); setFilterPop(null); return; }
    if (!headerOn) setHeaderRow(true);
    keepFilters({});
  };
  const setFilter = (c: number, hide: string[]) => {
    const next = { ...(filters ?? {}) };
    if (hide.length === 0) delete next[c]; else next[c] = hide;
    keepFilters(next);
  };
  const toggleProtect = () => { if (!protect) commit(null); setProtect(!protect); keepView({ protect: !protect || undefined }); setNotice(protect ? 'Unprotected: its cells can be changed again.' : nextOpen(data.styles, focus) ? 'Protected: only the cells left open can be changed. Tab goes from one to the next.' : 'Protected: its cells can’t be changed until you unprotect it.'); };
  const toggleFreeze = () => { setFreeze(!freeze); writeKept(FREEZE_KEY, place, freeze ? undefined : true); keepView({ freeze: !freeze }); };
  const setWidth = (c: number, w: number | undefined) => {
    setWidths((cur) => {
      const next = { ...cur };
      if (w === undefined) delete next[c]; else next[c] = Math.round(Math.max(44, Math.min(640, w)));
      writeKept(WIDTHS_KEY, place, next);
      keepView({ widths: next });
      return next;
    });
  };
  const setHeight = (r: number, h: number | undefined) => {
    setHeights((cur) => {
      const next = { ...cur };
      if (h === undefined) delete next[r]; else next[r] = Math.round(Math.max(16, Math.min(400, h)));
      keepView({ heights: Object.keys(next).length ? next : undefined });
      return next;
    });
  };
  const resizeRowFrom = (r: number, e: ReactPointerEvent<HTMLSpanElement>) => {
    e.preventDefault();
    e.stopPropagation();
    const y0 = e.clientY;
    const h0 = (e.currentTarget.closest('tr') as HTMLElement | null)?.getBoundingClientRect().height ?? 32;
    const move = (ev: PointerEvent) => setHeight(r, h0 + ev.clientY - y0);
    const up = () => { window.removeEventListener('pointermove', move); window.removeEventListener('pointerup', up); };
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', up);
  };
  const fitColumn = (c: number) => {
    let w = textWidth(columnName(c)) + 24;
    for (let r = 0; r < used.rows; r++) w = Math.max(w, textWidth(display(r, c), headerOn && r === 0) + 18);
    setWidth(c, w);
  };
  const resizeFrom = (c: number, e: ReactPointerEvent<HTMLSpanElement>) => {
    e.preventDefault();
    e.stopPropagation();
    const x0 = e.clientX;
    const w0 = colWidth(c);
    const move = (ev: PointerEvent) => setWidth(c, w0 + ev.clientX - x0);
    const up = () => { window.removeEventListener('pointermove', move); window.removeEventListener('pointerup', up); };
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', up);
  };

  // ---------- Find ----------
  const matches = finding ? findCells(data.cells, data.values, finding.query) : [];
  const matchKeys = new Set(matches.map((m) => `${m.r}:${m.c}`));
  const openFind = (replace = false) => {
    setFinding((f) => f ?? { query: '', at: 0 });
    setReplaced(null);
    if (replace) setReplacing((v) => v ?? ''); 
    afterPaint(() => { findInput.current?.focus(); findInput.current?.select(); });
  };
  openFindNow.current = openFind;
  const goMatch = (at: number) => {
    if (!finding || matches.length === 0) return;
    const i = ((at % matches.length) + matches.length) % matches.length;
    setFinding({ ...finding, at: i });
    select(matches[i]!);
  };
  const closeFind = () => { setFinding(null); setReplacing(null); setReplaced(null); grid.current?.focus(); };
  /** Replace the match chosen and go to the next (Replace), or every match at once, as one undo step (Replace all). */
  const replaceNow = (all: boolean) => {
    if (!finding || replacing === null) return;
    const at = matches[Math.min(finding.at, matches.length - 1)];
    const changes = replaceIn(data.cells, finding.query, replacing, all ? undefined : at);
    setReplaced(all ? (changes.length === 0 ? 'Nothing to replace' : `Replaced ${changes.length === 1 ? 'one cell' : `${changes.length} cells`}`) : null);
    if (changes.length === 0) return;
    void apply(changes);
    if (!all && matches.length > 1) { const next = matches[(finding.at + 1) % matches.length]!; select(next); }
  };

  const onGridKey = (e: KeyboardEvent<HTMLDivElement>) => {
    const mod = e.ctrlKey || e.metaKey;
    // Keys typed before the cell's editor has focus still go into it.
    if (edit) {
      if (e.target !== cellInput.current && e.target !== barInput.current && e.key.length === 1 && !mod) { setEdit((v) => (v ? { ...v, text: v.text + e.key, caret: v.text.length + 1 } : v)); e.preventDefault(); }
      return;
    }
    const k = e.key;
    if (mod && !e.altKey && !e.shiftKey && k.toLowerCase() === 'f') { openFind(); e.preventDefault(); e.stopPropagation(); return; }
    if (mod && !e.altKey && !e.shiftKey && k.toLowerCase() === 'h') { openFind(true); e.preventDefault(); e.stopPropagation(); return; }
    // By the key, not the letter: with Alt held, a Mac's = types something else.
    if (e.altKey && !mod && !e.shiftKey && e.code === 'Equal') { quick('SUM'); e.preventDefault(); e.stopPropagation(); return; }
    if (mod && e.shiftKey && !e.altKey && k.toLowerCase() === 'l') { toggleFilter(); e.preventDefault(); e.stopPropagation(); return; }
    // Bold, italic and underline, as in Excel.
    if (mod && !e.altKey && !e.shiftKey && sheets.canStyle && ['b', 'i', 'u'].includes(k.toLowerCase())) { void styleCells({ toggle: k.toLowerCase() as 'b' | 'i' | 'u' }); e.preventDefault(); e.stopPropagation(); return; }
    // Space ticks a checkbox cell, and Alt+Down opens a dropdown cell's list, as in Google Sheets.
    const here = data.styles?.[cellName(focus.r, focus.c)];
    if (k === ' ' && !mod && !e.shiftKey && !e.altKey && here?.check) {
      const on = !isTicked(shown(focus.r, focus.c));
      const changes: CellChange[] = [];
      for (let r = sel.r0; r <= sel.r1; r++) for (let c = sel.c0; c <= sel.c1; c++) if (data.styles?.[cellName(r, c)]?.check) changes.push({ row: r, col: c, text: on ? 'TRUE' : 'FALSE' });
      void apply(changes);
      e.preventDefault();
      return;
    }
    if (e.altKey && !mod && k === 'ArrowDown' && here?.pick) {
      const b = grid.current?.querySelector<HTMLElement>(`[data-cell="${focus.r}:${focus.c}"]`)?.getBoundingClientRect();
      if (b) setPickMenu({ r: focus.r, c: focus.c, x: b.left, y: b.bottom + 2 });
      e.preventDefault();
      return;
    }
    // Alt+Down on a header cell opens its filter, as in Excel.
    if (e.altKey && !mod && k === 'ArrowDown' && filters && headerOn && focus.r === 0 && focus.c < used.cols) {
      const b = grid.current?.querySelector<HTMLElement>(`[data-cell="0:${focus.c}"] .sheet-filter-btn`)?.getBoundingClientRect();
      if (b) setFilterPop({ c: focus.c, x: b.left, y: b.bottom + 4 });
      e.preventDefault();
      return;
    }
    const arrows: Record<string, [number, number]> = { ArrowUp: [-1, 0], ArrowDown: [1, 0], ArrowLeft: [0, -1], ArrowRight: [0, 1] };
    // A header row is in view wherever the sheet is scrolled to, so going to it goes to the top by itself.
    const go = (p: Pos) => { const q = { r: Math.max(0, Math.min(height + 200, p.r)), c: Math.max(0, Math.min(51, p.c)) }; if (e.shiftKey) setFocus(q); else select(q); if (q.r === 0) grid.current?.scrollTo({ top: 0 }); };
    if (arrows[k]) {
      const [dr, dc] = arrows[k]!;
      // Rows a filter hides are passed over, as in Excel.
      // A merged block is one cell to the arrows: they go past its far edge.
      const byBlock = blockAt.has(`${focus.r}:${focus.c}`) || blockAt.has(`${focus.r + dr}:${focus.c + dc}`);
      go(mod ? jump(data.cells, focus.r, focus.c, dr, dc, Math.max(height, used.rows + 1), width - 1) : byBlock ? stepFrom(focus, dr, dc, blockAt) : { r: dr ? nextShownRow(focus.r, dr, hidden, height + 200) : focus.r, c: focus.c + dc });
    } else if (k === 'Tab' && !mod) { const to = (protect && nextOpen(data.styles, focus, e.shiftKey)) || stepFrom(focus, 0, e.shiftKey ? -1 : 1, blockAt); select(tabbed(focus, { r: to.r, c: Math.max(0, to.c) }, e.shiftKey)); } else if (k === 'Home') { go(mod ? { r: 0, c: 0 } : { r: focus.r, c: 0 }); } else if (k === 'End') { go(mod ? dataEnd() : { r: focus.r, c: Math.max(0, (data.cells[focus.r]?.length ?? 1) - 1) }); } else if (k === 'PageDown' || k === 'PageUp') { go({ r: focus.r + (k === 'PageDown' ? 20 : -20), c: focus.c }); } else if (k === 'Enter' || k === 'F2') { startEdit(raw(focus.r, focus.c)); } else if (k === 'Delete' || k === 'Backspace') { clearRange(sel); } else if (k === 'Escape') { select(focus); } else if (mod && k.toLowerCase() === 'a') { select({ r: 0, c: 0 }, dataEnd()); } else if (mod && k.toLowerCase() === 'z') { void (e.shiftKey ? redo() : undo()); } else if (mod && k.toLowerCase() === 'y') { void redo(); } else if (mod && k.toLowerCase() === 'd') { fillOver('down'); } else if (mod && k.toLowerCase() === 'r') { fillOver('right'); } else if (e.shiftKey && k === ' ') { select({ r: sel.r0, c: 0 }, { r: sel.r1, c: Math.max(width - 1, used.cols - 1) }); } else if (mod && k === ' ') { select({ r: 0, c: sel.c0 }, { r: Math.max(used.rows - 1, height - 1), c: sel.c1 }); } else if (k.length === 1 && !mod && !e.altKey) {
      // Typing over a cell starts a new value, as in any spreadsheet.
      startEdit(k);
    } else return;
    e.preventDefault();
  };

  const formula = edit ? edit.text : raw(focus.r, focus.c);
  const refs = edit ? refsIn(edit.text) : [];
  const showReview = review && !kept && (changed.size > 0 || (noSide && newCharts.size > 0));
  // A row or column Mobius put in is marked across the table, as far as it is still there.
  const changedRows = new Set([...changed].map((k) => Number(k.split(':')[0]))), changedCols = new Set([...changed].map((k) => Number(k.split(':')[1])));
  const markedNew = (r: number, c: number) => noSide && r < used.rows && c < used.cols && ((did?.rows !== undefined && r >= did.rows[0] && r <= did.rows[1] && changedRows.has(r)) || (did?.cols !== undefined && c >= did.cols[0] && c <= did.cols[1] && changedCols.has(c)));
  const newChartWords = newCharts.size === 1 ? 'a chart' : `${newCharts.size} charts`;
  const didWords = changed.size === 0 ? `Added ${newChartWords}` : `${did?.text ?? (changed.size === 1 ? 'Changed one cell' : `Changed ${changed.size} cells`)}${newCharts.size ? ` and ${newChartWords}` : ''}`;
  const stats = rangeSize(sel) > 1 ? selectionStats(valuesIn(sel)) : null;
  glance.current = stats ? { range: rangeName(sel), facts: selectionGlance(stats) } : null;
  const fillRange = fillTo ? rangeOf({ r: sel.r0, c: sel.c0 }, fillTo) : null;
  // A cell's edges on a range; a merged cell reaches to (r2, c2).
  const edges = (g: Range, r: number, c: number, color: string, w = 2, r2 = r, c2 = c) => (!inRange(g, r, c) ? [] : [
    r === g.r0 ? `inset 0 ${w}px 0 0 ${color}` : '', r2 === g.r1 ? `inset 0 -${w}px 0 0 ${color}` : '',
    c === g.c0 ? `inset ${w}px 0 0 0 ${color}` : '', c2 === g.c1 ? `inset -${w}px 0 0 0 ${color}` : '',
  ].filter(Boolean));
  const popupAt = (edit?.where === 'bar' ? barInput.current : cellInput.current)?.getBoundingClientRect();
  const multi = rangeSize(sel) > 1;
  const rowsWord = sel.r1 > sel.r0 ? `${sel.r1 - sel.r0 + 1} rows` : 'row';
  const colsWord = sel.c1 > sel.c0 ? `${sel.c1 - sel.c0 + 1} columns` : 'column';

  const back = (run: () => void) => () => { grid.current?.focus(); run(); };
  const mergeHere = touchesMerge(merges, sel);
  const toggleMerge = () => {
    const next = mergeHere ? unmerged(merges, sel) : merged(merges, sel);
    setMerges(next);
    keepView({ merges: next.length ? mergeNames(next) : undefined });
    select({ r: sel.r0, c: sel.c0 }, { r: sel.r1, c: sel.c1 });
  };
  const mergeEntry: MenuEntry = { label: mergeHere ? 'Unmerge cells' : 'Merge cells', disabled: !mergeHere && rangeSize(sel) < 2, run: back(toggleMerge) };
  const check = (on: boolean) => <span className="ui-menu-icon" aria-hidden="true">{on ? '✓' : ''}</span>;
  const tableEntries: MenuEntry[] = [
    { label: 'Add row above', run: back(() => void shiftAt('row', sel.r0, true)) },
    { label: 'Add row below', run: back(() => void shiftAt('row', sel.r1 + 1, true)) },
    { label: 'Add column before', run: back(() => void shiftAt('column', sel.c0, true)) },
    { label: 'Add column after', run: back(() => void shiftAt('column', sel.c1 + 1, true)) },
    { label: 'Header row', icon: check(headerOn), separated: true, run: back(() => setHeaderRow(!headerOn)) },
    { label: 'Filter', icon: check(filters !== null), keys: 'Ctrl+Shift+L', run: back(toggleFilter) },
    { label: 'Freeze first column', icon: check(freeze), run: back(toggleFreeze) },
    { label: 'Fit column to its contents', run: back(() => fitColumn(focus.c)) },
    { label: `Delete ${rowsWord}`, danger: true, separated: true, run: back(() => void (async () => { for (let r = sel.r1; r >= sel.r0; r--) await shiftAt('row', r, false); })()) },
    { label: `Delete ${colsWord}`, danger: true, run: back(() => void (async () => { for (let c = sel.c1; c >= sel.c0; c--) await shiftAt('column', c, false); })()) },
  ];
  const sortEntries: MenuEntry[] = [
    { label: `Sort by ${columnName(focus.c)}, A to Z`, run: back(() => sortBy(focus.c, true)) },
    { label: `Sort by ${columnName(focus.c)}, Z to A`, run: back(() => sortBy(focus.c, false)) },
  ];
  const canQuick = quickTarget(data.cells, data.values, sel) !== null;
  const sumEntries: MenuEntry[] = ([['SUM', 'Sum'], ['AVERAGE', 'Average'], ['MIN', 'Minimum'], ['MAX', 'Maximum'], ['COUNT', 'Count']] as const)
    .map(([fn, label]) => ({ label, disabled: !canQuick, run: back(() => quick(fn)) }));
  const cellEntries: MenuEntry[] = [
    { label: 'Cut', keys: 'Ctrl+X', run: back(() => document.execCommand('cut')) },
    { label: 'Copy', keys: 'Ctrl+C', run: back(() => document.execCommand('copy')) },
    { label: 'Paste', keys: 'Ctrl+V', run: back(() => void navigator.clipboard?.readText().then((t) => { if (t) pasteText(t); }).catch(() => {})) },
    { label: 'Clear', keys: 'Delete', run: back(() => clearRange(sel)) },
    { label: 'Use in…', disabled: used.rows === 0, run: () => useIn([handOver(false)]) },
    { ...mergeEntry, separated: true },
    ...sortEntries.map((e, i) => (i === 0 ? { ...e, separated: true } : e)),
    ...tableEntries.map((e, i) => (i === 0 ? { ...e, separated: true } : e)),
    ...(noSide && sheets.canName && !multi && numberIn(shown(focus.r, focus.c)) !== null ? [{ label: 'Keep at the foot…', separated: true, run: () => setNamesOpen(true) }] : []),
    ...(keepOnDesk ? [{ label: 'Keep on the Desk', separated: true, run: back(() => keepOnDesk(cellsCard(data, sel))) }] : []),
    ...(sheets.canStyle && sheets.canView ? [{ label: 'Leave open when protected', separated: true, disabled: protect, icon: check(allOpen(data.styles, sel)), run: back(() => void styleCells({ open: !allOpen(data.styles, sel) })) }] : []),
  ];
  const focusStyle = data.styles?.[cellName(focus.r, focus.c)];
  const toneEntries = (key: 'fill' | 'ink'): ToneEntry[] => [
    { label: key === 'fill' ? 'No fill' : 'Automatic', icon: check(!focusStyle?.[key]), run: back(() => void styleCells(key === 'fill' ? { fill: null } : { ink: null })) },
    ...RULE_TONES.filter((t) => key === 'ink' || t.id !== 'ink').map((t, i) => ({ label: t.name, tone: toneColour(t.id), separated: i === 0, icon: <span className="sheet-tone-dot" style={{ background: toneColour(t.id) }} aria-hidden="true" />, checked: focusStyle?.[key] === t.id, run: back(() => void styleCells(key === 'fill' ? { fill: t.id } : { ink: t.id })) })),
  ];
  const tableLookEntries: ToneEntry[] = TABLE_TONES.map((t) => ({ tone: toneColour(t), label: RULE_TONES.find((x) => x.id === t)?.name ?? t, icon: <span className="sheet-tone-dot" style={{ background: toneColour(t) }} aria-hidden="true" />, run: back(() => void formatAsTable(t)) }));
  const alignEntries: MenuEntry[] = [
    ...(['left', 'center', 'right'] as const).map((a) => ({ label: a === 'center' ? 'Center' : a === 'left' ? 'Left' : 'Right', checked: focusStyle?.align === a, run: back(() => void styleCells({ align: a })) })),
    { label: 'As the value suggests', separated: true, checked: !focusStyle?.align, run: back(() => void styleCells({ align: null })) },
    { ...mergeEntry, separated: true },
    { label: 'Clear styles', separated: true, run: back(() => void styleCells({ clear: true })) },
  ];
  const borderEntries: MenuEntry[] = ([['bottom', 'Bottom border'], ['top', 'Top border'], ['outside', 'Outside borders'], ['all', 'All borders'], ['none', 'No border']] as const)
    .map(([kind, label], i) => ({ label, separated: i === 4, run: back(() => void styleCells({ border: kind })) }));
  const formatEntries = (c0: number, c1: number): MenuEntry[] => NUMBER_FORMATS.map((f) => ({
    label: `${f.label} (${f.example})`, icon: check((formats[c0] ?? 'auto') === f.id), run: back(() => setFormat(c0, c1, f.id)),
  }));
  const columnEntries = (c: number): MenuEntry[] => [
    { label: 'Sort A to Z', run: back(() => sortBy(c, true)) },
    { label: 'Sort Z to A', run: back(() => sortBy(c, false)) },
    { label: 'Add column before', separated: true, run: back(() => void shiftAt('column', c, true)) },
    { label: 'Add column after', run: back(() => void shiftAt('column', c + 1, true)) },
    { label: 'Fit to contents', run: back(() => fitColumn(c)) },
    ...formatEntries(c, c).map((e, i) => (i === 0 ? { ...e, separated: true } : e)),
    { label: 'Delete column', danger: true, separated: true, run: back(() => void shiftAt('column', c, false)) },
  ];

  const deleteRows = back(() => void (async () => { for (let r = sel.r1; r >= sel.r0; r--) await shiftAt('row', r, false); })());
  const deleteCols = back(() => void (async () => { for (let c = sel.c1; c >= sel.c0; c--) await shiftAt('column', c, false); })());
  const functionEntry = (f: (typeof FUNCTIONS)[number]): MenuEntry => ({ label: f.name, detail: f.about, run: () => { grid.current?.focus(); if (locked([focus])) return; setAnchor(focus); setEdit({ at: focus, text: `=${f.name}(`, where: 'cell', caret: f.name.length + 2 }); setPick(null); setSuggest(0); } });
  const functionGroups = FUNCTION_GROUPS.map((g) => ({ label: g.label, entries: g.names.flatMap((n) => FUNCTIONS.filter((f) => f.name === n)).map(functionEntry) }));
  // ---------- Named cells and ranges ----------
  const names = data.names ?? [];
  const sums = noSide ? footSums(data.cells, data.values, footerAt, headerOn, names, data.sheet, display) : [];
  const goName = (n: SheetName) => {
    const g = parseRange(n.range);
    if (!g) return;
    grid.current?.focus();
    if (n.sheet === data.sheet) select({ r: g.r0, c: g.c0 }, { r: g.r1, c: g.c1 });
    else { goingTo.current = { sheet: n.sheet, range: n.range }; void sheets.open(data.workbook, n.sheet); }
  };
  /** The Name box, as Excel's: a cell or range goes there, a name goes to its cells, a new name names the chosen cells. */
  const nameBoxDone = async (text: string) => {
    const t = text.trim();
    setNameBox(null);
    if (!t || t === rangeName(sel)) { grid.current?.focus(); return; }
    const g = parseRange(t);
    if (g) { grid.current?.focus(); select({ r: g.r0, c: g.c0 }, { r: g.r1, c: g.c1 }); return; }
    const known = names.find((n) => n.name.toLowerCase() === t.toLowerCase());
    if (known) { goName(known); return; }
    if (!isCellName(t)) { setNotice(`"${t}" is not a cell or a name. A name starts with a letter and has no spaces.`); grid.current?.focus(); return; }
    if (await sheets.setNames([{ name: t, sheet: data.sheet, range: rangeName(sel) }])) setNotice(`Named ${rangeName(sel)} ${t}. Use it in formulas as =${t}.`);
    grid.current?.focus();
  };

  const goError = () => { const p = nextError(data.values, focus); if (p) { grid.current?.focus(); select(p); } };
  const removeDuplicates = () => {
    const r0 = headerOn ? 1 : 0;
    const r1 = Math.max(r0, used.rows - (hasFooter(data.cells) ? 2 : 1));
    const block = sel.r1 > sel.r0 && !(sel.r0 <= r0 && sel.r1 >= r1);
    const rows = block ? { r0: Math.max(sel.r0, r0), r1: Math.min(sel.r1, r1) } : { r0, r1 };
    const got = withoutDuplicates(data.cells, data.values, rows.r0, rows.r1);
    setNotice(got.removed === 0 ? 'No duplicate rows' : got.removed === 1 ? 'Removed one duplicate row' : `Removed ${got.removed} duplicate rows`);
    void apply(got.changes);
  };
  // Charts: a block with names along its first row and column and numbers in the rest.
  // With one cell chosen, the table it is in is the block; its row of totals stays out, as it would dwarf the rest.
  const around = rangeSize(sel) === 1 ? regionAround(data.cells, focus.r, focus.c) : null;
  const toChart = around ? { ...around, r1: around.r1 === footerAt && around.r1 - around.r0 > 1 ? around.r1 - 1 : around.r1 } : sel;
  const canChartSel = sheets.canChart && toChart.r1 > toChart.r0 && toChart.c1 > toChart.c0 && chartData(rangeName(toChart), data.values) !== null;
  const chart = chosenChart ? data.charts?.find((c) => c.at === chosenChart) ?? null : null;
  const addChart = (kind: SheetChart['kind']) => {
    if (!canChartSel) return;
    const taken = new Set((data.charts ?? []).map((c) => c.at));
    let r = toChart.r0;
    while (taken.has(cellName(r, used.cols + 1))) r++;
    const at = cellName(r, used.cols + 1);
    void sheets.setCharts([{ at, kind, range: rangeName(toChart) }]).then((ok) => { if (ok) { setChosenChart(at); if (noSide) showCards(true); } });
  };
  const changeChart = (change: { kind?: SheetChart['kind']; range?: string }) => {
    if (!chart) return;
    void sheets.setCharts([{ at: chart.at, kind: change.kind ?? chart.kind, range: change.range ?? chart.range, ...(chart.title ? { title: chart.title } : {}) }]);
  };
  // The one-row bar's lists (SheetsBar.tsx).
  const addPicture: MenuEntry[] = sheets.canChart ? CHART_KINDS.map((k) => ({ label: `${k.label} chart`, disabled: !canChartSel, ...(canChartSel ? {} : { detail: 'Choose cells with numbers first' }), run: () => addChart(k.id) })) : [];
  const adds: MenuEntry[] = [
    ...addPicture,
    { label: 'PivotTable…', run: () => setPivotOpen(true) },
    { label: 'Compare groups…', run: () => setCompareOpen(true) },
    ...(sheets.canStyle ? [{ label: 'Dropdown…', separated: true, run: () => setPickOpen(true) }, { label: 'Checkbox', checked: allChecks(data.styles, sel), run: back(() => void styleCells({ check: !allChecks(data.styles, sel) })) }] : []),
    { label: 'Row above', separated: true, run: back(() => void shiftAt('row', sel.r0, true)) },
    { label: 'Row below', run: back(() => void shiftAt('row', sel.r1 + 1, true)) },
    { label: 'Column before', run: back(() => void shiftAt('column', sel.c0, true)) },
    { label: 'Column after', run: back(() => void shiftAt('column', sel.c1 + 1, true)) },
  ];
  // What the card beside the grid is headed with: the chosen columns by the names in their first row, or by their letters.
  const columnTitle = (c: number) => (headerOn && shown(0, c).trim()) || `Column ${columnName(c)}`;
  const chosenColumns = sel.c0 === sel.c1 ? columnTitle(sel.c0) : `${columnTitle(sel.c0)} ${sel.c1 === sel.c0 + 1 ? 'and' : 'to'} ${columnTitle(sel.c1)}`;
  const cellStyles: CellStyles | null = sheets.canStyle ? {
    bold: allHave(data.styles, sel, 'b'), italic: allHave(data.styles, sel, 'i'), underline: allHave(data.styles, sel, 'u'),
    mark: (m) => back(() => void styleCells({ toggle: m }))(),
    align: alignEntries.slice(0, 3), fill: toneEntries('fill'), ink: toneEntries('ink'), borders: borderEntries, tables: tableLookEntries,
    rows: [mergeEntry, ...(sheets.canRule ? [{ label: 'Conditional formatting…', run: () => setRulesOpen(true) }] : []), { label: 'Clear styles', run: back(() => void styleCells({ clear: true })) }],
  } : null;
  const arrangeEntries: MenuEntry[] = [
    ...sortEntries,
    { label: 'Filter', separated: true, keys: 'Ctrl+Shift+L', checked: filters !== null, run: back(toggleFilter) },
    { label: 'Remove duplicates', run: back(removeDuplicates) },
  ];
  const wholeSheet: MenuEntry[] = [
    ...(sheets.canRename ? [{ label: 'Rename workbook…', run: () => sheets.setRenamingWorkbook(data.workbook) }] : []),
    { label: 'Header row', separated: sheets.canRename, checked: headerOn, run: back(() => setHeaderRow(!headerOn)) },
    { label: 'Freeze first column', checked: freeze, run: back(toggleFreeze) },
    { label: 'Protect sheet', checked: protect, disabled: !sheets.canView, run: back(toggleProtect) },
    { label: 'Names…', separated: true, disabled: !sheets.canName, run: () => setNamesOpen(true) },
    ...(noSide && sheets.canRule ? [{ label: 'Conditional formatting…', run: () => setRulesOpen(true) }] : []),
    ...(noSide && chartCount > 0 ? [{ label: 'Show charts', checked: cards, run: () => showCards(!cards) }] : []),
    { label: 'Goal seek…', disabled: !sheets.canGoalSeek, run: () => setGoalOpen(true) },
  ];
  const cellTools: MenuEntry[] = [
    { label: 'Fit column', run: back(() => fitColumn(focus.c)) },
    { label: `Delete ${rowsWord}`, run: deleteRows },
    { label: `Delete ${colsWord}`, run: deleteCols },
  ];
  // One merged cell is one cell: the bar would only cover what stands under it.
  const oneBlock = blockAt.get(`${sel.r0}:${sel.c0}`);
  const oneCell = oneBlock !== undefined && oneBlock.r0 === sel.r0 && oneBlock.c0 === sel.c0 && oneBlock.r1 === sel.r1 && oneBlock.c1 === sel.c1;
  const showBar = multi && !oneCell && !chosenChart && !edit && !finding && !menu && !colMenu && !filterPop && !fillTo;
  return (
    <section className="sheet-page" data-no-side={noSide || undefined} aria-label={`Sheet: ${data.sheet}`}>
      {printing && createPortal(
        <div className="sheets-print" role="presentation">
          <h1>{data.sheet}</h1>
          <table>
            {headerOn && <thead><tr>{Array.from({ length: used.cols }, (_, c) => <th key={c}>{display(0, c)}</th>)}</tr></thead>}
            <tbody>
              {Array.from({ length: used.rows }, (_, r) => r).filter((r) => !(headerOn && r === 0) && !hidden.has(r)).map((r) => (
                <tr key={r}>{Array.from({ length: used.cols }, (_, c) => { const v = display(r, c); return <td key={c} data-number={/^-?[\d,.]+%?$/.test(v.trim()) || undefined}>{v}</td>; })}</tr>
              ))}
            </tbody>
          </table>
        </div>, document.body)}
      {/* Undo and Redo are the shell's, pinned at the tool row's start: they press the sheet's own. */}
      <ToolbarUndoFrom undo={() => void undo()} redo={() => void redo()} canUndo={steps.undo.length > 0} canRedo={steps.redo.length > 0} />
      {one && <SheetsBar add={adds} style={cellStyles} number={formatEntries(sel.c0, sel.c1)} sums={sumEntries} arrange={arrangeEntries} errors={{ count: errorCount, next: goError }}
        chart={chart ? {
          kinds: CHART_KINDS.map((k) => ({ label: k.label, checked: chart.kind === k.id, run: () => changeChart({ kind: k.id }) })),
          cells: [
            { label: `Show ${chart.range}`, run: () => { const g = parseRange(chart.range); if (g) { setChosenChart(null); grid.current?.focus(); select({ r: g.r0, c: g.c0 }, { r: g.r1, c: g.c1 }); } } },
            { label: `Draw ${rangeName(toChart)} instead`, disabled: !canChartSel || rangeName(toChart) === chart.range, run: () => changeChart({ range: rangeName(toChart) }) },
          ],
          remove: () => { void sheets.setCharts([{ at: chart.at, remove: true }]); setChosenChart(null); },
        } : null}
        name={wholeSheet} share={[useInEntry(() => handOver(true), { detail: 'The sheet, as a table', disabled: used.rows === 0 }), ...share]} tools={[{ label: 'Cells', entries: [...cellTools, { label: 'Find and replace', keys: 'Ctrl+H', run: () => openFind(true) }] }, ...functionGroups.map((g) => ({ label: g.label, entries: g.entries }))]} />}
      {!one && <>
      <SheetToolbarTabs />
      <ChartTab when={chart !== null} />
      {/* Home: the clipboard, how numbers look, finding, and taking rows and columns out. */}
      <ToolbarControls label="Clipboard">
        {toolText('Cut', 'Cut the chosen cells (Ctrl+X)', back(() => document.execCommand('cut')))}
        {toolText('Copy', 'Copy the chosen cells (Ctrl+C)', back(() => document.execCommand('copy')))}
        {toolText('Paste', 'Paste into the chosen cells (Ctrl+V)', back(() => void navigator.clipboard?.readText().then((t) => { if (t) pasteText(t); }).catch(() => {})))}
      </ToolbarControls>
      {sheets.canStyle && (
        <ToolbarControls label="Font">
          {toolText('B', 'Bold (Ctrl+B)', () => void styleCells({ toggle: 'b' }), { pressed: allHave(data.styles, sel, 'b'), className: 'sheet-font-b' })}
          {toolText('I', 'Italic (Ctrl+I)', () => void styleCells({ toggle: 'i' }), { pressed: allHave(data.styles, sel, 'i'), className: 'sheet-font-i' })}
          {toolText('U', 'Underline (Ctrl+U)', () => void styleCells({ toggle: 'u' }), { pressed: allHave(data.styles, sel, 'u'), className: 'sheet-font-u' })}
          <ToolbarItem priority="normal" menu={toneEntries('fill')}>
            <Menu label="Fill color" entries={toneEntries('fill')} trigger={<button type="button" className="strip-btn sheet-tone-btn" aria-label="Fill color" title="Fill color" onMouseDown={keep}><Icon d={ICONS.fill} /></button>} />
          </ToolbarItem>
          <ToolbarItem priority="normal" menu={toneEntries('ink')}>
            <Menu label="Text color" entries={toneEntries('ink')} trigger={<button type="button" className="strip-btn sheet-tone-btn" aria-label="Text color" title="Text color" onMouseDown={keep}><Icon d={ICONS.ink} /></button>} />
          </ToolbarItem>
          <ToolbarItem priority="normal" menu={borderEntries}>
            <Menu label="Borders" entries={borderEntries} trigger={<button type="button" className="strip-btn" aria-label="Borders" title="Borders: lines along the chosen cells' edges" onMouseDown={keep}><Icon d={ICONS.border} /></button>} />
          </ToolbarItem>
          <ToolbarItem priority="low" menu={tableLookEntries}>
            <Menu label="Format as table" entries={tableLookEntries} trigger={<button type="button" className="strip-btn" aria-label="Format as table" title="Format as table: a colored header row and banded rows" onMouseDown={keep}><Icon d="M3.5 4.5h13v11h-13zM3.5 8h13M3.5 11.5h13M9 4.5v11" /></button>} />
          </ToolbarItem>
          <ToolbarItem priority="low" menu={alignEntries}>
            <Menu label="Align" entries={alignEntries} trigger={<button type="button" className="strip-btn" aria-label="Align" title="Line up the text: left, center or right" onMouseDown={keep}><Icon d={ICONS.align} /></button>} />
          </ToolbarItem>
        </ToolbarControls>
      )}
      <ToolbarControls label="Number">
        <ToolbarItem priority="keep" menu={formatEntries(sel.c0, sel.c1)}>
          <Menu label="Number format" entries={formatEntries(sel.c0, sel.c1)} trigger={<button type="button" className="strip-btn" aria-label="Number format" title="Number format" onMouseDown={keep}><Icon d={ICONS.format} /></button>} />
        </ToolbarItem>
      </ToolbarControls>
      <ToolbarControls label="Find">
        {toolText('Find', 'Find in the sheet (Ctrl+F)', () => openFind())}
        {toolText('Replace', 'Find and replace (Ctrl+H)', () => openFind(true))}
      </ToolbarControls>
      {sheets.canRule && (
        <ToolbarControls label="Styles">
          {toolText('Conditional formatting', 'Color cells by what they hold: over a number, between two, containing a word, or a color scale', () => setRulesOpen(true))}
        </ToolbarControls>
      )}
      <ToolbarControls label="Cells">
        <ToolbarItem priority="low">{toolText(`Delete ${rowsWord}`, `Take out the chosen ${rowsWord}`, deleteRows, { danger: true })}</ToolbarItem>
        <ToolbarItem priority="low">{toolText(`Delete ${colsWord}`, `Take out the chosen ${colsWord}`, deleteCols, { danger: true })}</ToolbarItem>
      </ToolbarControls>
      {/* Insert: rows and columns, and a chart of the chosen cells. */}
      <ToolbarControls label="Rows and columns" tab="insert">
        {toolText('Row above', 'Add a row above the chosen cells', back(() => void shiftAt('row', sel.r0, true)))}
        {toolText('Row below', 'Add a row below the chosen cells', back(() => void shiftAt('row', sel.r1 + 1, true)))}
        {toolText('Column before', 'Add a column before the chosen cells', back(() => void shiftAt('column', sel.c0, true)))}
        {toolText('Column after', 'Add a column after the chosen cells', back(() => void shiftAt('column', sel.c1 + 1, true)))}
      </ToolbarControls>
      <ToolbarControls label="Tables" tab="insert">
        {toolText('PivotTable', 'Sum, count or average a table by the values in its columns, on a new sheet', () => setPivotOpen(true))}
        {toolText('Compare groups', 'See whether the averages of two or more groups really differ, on a new sheet', () => setCompareOpen(true))}
      </ToolbarControls>
      {sheets.canChart && (
        <ToolbarControls label="Chart" tab="insert">
          {CHART_KINDS.map((k) => <ToolbarItem key={k.id}>{toolText(`${k.label} chart`, canChartSel ? `A ${k.label.toLowerCase()} chart of ${rangeName(toChart)}` : 'Choose a block of cells first: names in the first row and column, numbers in the rest', () => addChart(k.id), { disabled: !canChartSel })}</ToolbarItem>)}
        </ToolbarControls>
      )}
      {/* Formulas: AutoSum, the function library, and checking for errors. */}
      <ToolbarControls label="AutoSum" tab="formulas">
        {toolText('AutoSum', canQuick ? 'Add up the chosen cells, the total going under them (Alt+=)' : 'Choose cells with numbers first', back(() => quick('SUM')), { disabled: !canQuick })}
        <ToolbarItem menu={sumEntries}>
          <Menu label="More sums" entries={sumEntries} trigger={<button type="button" className="strip-btn" aria-label="More sums" title="Average, minimum, maximum or count" onMouseDown={keep}><Icon d={ICONS.sum} /></button>} />
        </ToolbarItem>
      </ToolbarControls>
      <ToolbarControls label="Library" tab="formulas">
        {functionGroups.map((g) => (
          <ToolbarItem key={g.label} priority={g.label === 'Logical' ? 'keep' : undefined} menu={g.entries}>
            <Menu label={`${g.label} functions`} entries={g.entries} trigger={<button type="button" className="strip-btn bar-text-btn" title={`Start a formula with a ${g.label.toLowerCase()} function in the chosen cell`} onMouseDown={keep}>{g.label}</button>} />
          </ToolbarItem>
        ))}
      </ToolbarControls>
      <ToolbarControls label="Names" tab="formulas">
        {toolText('Name manager', 'Name cells to use in formulas, and see every name in the workbook', () => setNamesOpen(true), { disabled: !sheets.canName })}
      </ToolbarControls>
      <ToolbarControls label="Check" tab="formulas">
        {toolText(errorCount ? `Next error (${errorCount})` : 'No errors', errorCount ? 'Go to the next cell whose formula gives an error' : 'No formula gives an error', goError, { disabled: errorCount === 0 })}
      </ToolbarControls>
      {/* Data: sorting, filtering, duplicates and how the table reads. */}
      <ToolbarControls label="Sort and filter" tab="data">
        {toolText('Sort A to Z', `Sort by ${columnName(focus.c)}, smallest first`, back(() => sortBy(focus.c, true)))}
        {toolText('Sort Z to A', `Sort by ${columnName(focus.c)}, largest first`, back(() => sortBy(focus.c, false)))}
        {toolText('Filter', 'Filter rows by a column’s values (Ctrl+Shift+L)', back(toggleFilter), { pressed: filters !== null })}
      </ToolbarControls>
      <ToolbarControls label="Tools" tab="data">
        {toolText('Remove duplicates', 'Take out rows that read the same as one above them', back(removeDuplicates))}
        {toolText('Protect sheet', protect ? 'Let this sheet’s cells be changed again' : 'Stop this sheet’s cells being changed, by you or by Mobius, until you unprotect it', back(toggleProtect), { pressed: protect, disabled: !sheets.canView })}
        {toolText('Leave open', 'Let the chosen cells still be filled in when the sheet is protected', back(() => void styleCells({ open: !allOpen(data.styles, sel) })), { pressed: allOpen(data.styles, sel), disabled: protect || !sheets.canView || !sheets.canStyle })}
        {toolText('Goal seek', 'Find the number for one cell that makes a formula come to the value you want', () => setGoalOpen(true), { disabled: !sheets.canGoalSeek })}
      </ToolbarControls>
      <ToolbarControls label="Data validation" tab="data">
        {toolText('Dropdown', 'Pick the chosen cells from a list of choices', () => setPickOpen(true), { disabled: !sheets.canStyle })}
        {toolText('Checkbox', 'Make the chosen cells boxes to tick (TRUE or FALSE)', back(() => void styleCells({ check: !allChecks(data.styles, sel) })), { pressed: allChecks(data.styles, sel), disabled: !sheets.canStyle })}
      </ToolbarControls>
      <ToolbarControls label="Table" tab="data">
        {toolText('Header row', 'The first row names the columns', back(() => setHeaderRow(!headerOn)), { pressed: headerOn })}
        {toolText('Freeze first column', 'Keep the first column in view while scrolling across', back(toggleFreeze), { pressed: freeze })}
        <ToolbarItem priority="low">{toolText('Fit column', 'Fit the column to its contents', back(() => fitColumn(focus.c)))}</ToolbarItem>
      </ToolbarControls>
      {/* The Chart tab: its kind, the cells it draws, and taking it away. */}
      {chart && (
        <>
          <ToolbarControls label="Chart type" tab="chart">
            {CHART_KINDS.map((k) => <ToolbarItem key={k.id}>{toolText(k.label, `Draw it as a ${k.label.toLowerCase()} chart`, () => changeChart({ kind: k.id }), { pressed: chart.kind === k.id })}</ToolbarItem>)}
          </ToolbarControls>
          <ToolbarControls label="Chart data" tab="chart">
            {toolText(`Draws ${chart.range}`, canChartSel ? `Draw ${rangeName(toChart)} instead` : 'Choose another block of cells to draw them instead', () => changeChart({ range: rangeName(toChart) }), { disabled: !canChartSel || rangeName(toChart) === chart.range })}
            {toolText('Show cells', 'Choose the cells it draws', () => { const g = parseRange(chart.range); if (g) { setChosenChart(null); grid.current?.focus(); select({ r: g.r0, c: g.c0 }, { r: g.r1, c: g.c1 }); } })}
          </ToolbarControls>
          <ToolbarControls label="Remove" tab="chart">
            {toolText('Remove chart', 'Take this chart away', () => { void sheets.setCharts([{ at: chart.at, remove: true }]); setChosenChart(null); }, { danger: true })}
          </ToolbarControls>
        </>
      )}
      </>}
      {inTheBar(<div className="sheet-formula-row" data-in-bar={fieldInBar || undefined}>
        {nameBox !== null ? (
          <input className="sheet-address sheet-name-box" aria-label="Name box" value={nameBox} autoFocus spellCheck={false} list="sheet-names"
            onChange={(e) => setNameBox(e.target.value)} onBlur={() => setNameBox(null)}
            onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); void nameBoxDone(nameBox); } else if (e.key === 'Escape') { e.preventDefault(); setNameBox(null); grid.current?.focus(); } }} />
        ) : (
          <button type="button" className="sheet-address" aria-label="Selected cell" title="Name box: type a cell, a range or a name to go there, or a new name for the chosen cells"
            onClick={() => setNameBox(rangeName(sel))}>{rangeName(sel)}</button>
        )}
        {names.length > 0 && <datalist id="sheet-names">{names.map((n) => <option key={n.name} value={n.name} />)}</datalist>}
        {one ? <Menu label="Functions" entries={functionGroups.flatMap((g) => g.entries.map((f, i) => ({ ...f, separated: i === 0 })))}
          trigger={<button type="button" className="sheet-fx" aria-label="Functions" title="Start a formula with a function" onMouseDown={keep}>ƒx</button>} />
          : <span className="sheet-fx" aria-hidden="true">ƒx</span>}
        <input
          ref={barInput}
          className="sheet-formula"
          aria-label="Cell contents"
          data-formula={formula.startsWith('=') || undefined}
          readOnly={!isOpen(focus.r, focus.c)}
          value={formula}
          placeholder="Type a value, or = for a formula"
          spellCheck={false}
          onFocus={(e) => { if (!isOpen(focus.r, focus.c)) return; if (!edit) { setEdit({ at: focus, text: raw(focus.r, focus.c), where: 'bar', caret: e.currentTarget.value.length }); setAnchor(focus); } else if (edit.where !== 'bar') setEdit({ ...edit, where: 'bar' }); }}
          onChange={(e) => typed(e.target.value, caretOf(e.target))}
          onSelect={(e) => { const caret = caretOf(e.currentTarget); setEdit((v) => (v && v.caret !== caret ? { ...v, caret } : v)); }}
          onKeyDown={onEditorKey}
          onBlur={(e) => { if (edit?.where === 'bar' && e.relatedTarget !== cellInput.current) commit(null); }}
        />
      </div>)}
      {finding && (
        <div className="sheet-find" role="search" aria-label="Find in sheet">
          <svg className="sheet-find-icon" viewBox="0 0 20 20" aria-hidden="true"><path d="M8.5 3.5a5 5 0 1 1 0 10 5 5 0 0 1 0-10zM12.2 12.2 16.5 16.5" /></svg>
          <input
            ref={findInput}
            type="search"
            aria-label="Find in sheet"
            placeholder="Find in sheet"
            value={finding.query}
            spellCheck={false}
            onChange={(e) => {
              const query = e.target.value;
              const found = findCells(data.cells, data.values, query);
              setFinding({ query, at: 0 });
              if (found[0]) select(found[0]);
            }}
            onKeyDown={(e) => {
              if (e.key === 'Enter') { goMatch(finding.at + (e.shiftKey ? -1 : 1)); e.preventDefault(); }
              else if (e.key === 'Escape') { closeFind(); e.preventDefault(); }
            }}
          />
          <span className="sheet-find-count" role="status" aria-live="polite">{finding.query.trim() ? (matches.length ? `${Math.min(finding.at, matches.length - 1) + 1} of ${matches.length}` : 'Not found') : ''}</span>
          <span className="sheet-tool-group">
            <button type="button" className="sheet-tool" aria-label="Previous match" title="Previous match (Shift+Enter)" disabled={matches.length === 0} onMouseDown={keep} onClick={() => goMatch(finding.at - 1)}><Icon d="M12.5 5 7.5 10l5 5" /></button>
            <button type="button" className="sheet-tool" aria-label="Next match" title="Next match (Enter)" disabled={matches.length === 0} onMouseDown={keep} onClick={() => goMatch(finding.at + 1)}><Icon d="M7.5 5l5 5-5 5" /></button>
          </span>
          <button type="button" className="sheet-tool" aria-label="Replace" aria-pressed={replacing !== null} title="Replace (Ctrl+H)" onMouseDown={keep}
            onClick={() => { const off = replacing !== null; setReplacing(off ? null : ''); setReplaced(null); if (off) findInput.current?.focus(); }}><Icon d="M4 7h9l-2.5-2.5M16 13H7l2.5 2.5" /></button>
          <button type="button" className="btn sheet-find-done" onClick={closeFind}>Done</button>
          {replacing !== null && (
            <div className="sheet-replace" role="group" aria-label="Replace">
              <input type="text" aria-label="Replace with" placeholder="Replace with" value={replacing} spellCheck={false} autoFocus
                onChange={(e) => { setReplacing(e.target.value); setReplaced(null); }}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') { replaceNow(e.ctrlKey || e.metaKey); e.preventDefault(); }
                  else if (e.key === 'Escape') { closeFind(); e.preventDefault(); }
                }} />
              <button type="button" className="btn" disabled={matches.length === 0} title="Replace this match, then go to the next (Enter)" onClick={() => replaceNow(false)}>Replace</button>
              <button type="button" className="btn" disabled={matches.length === 0} title="Replace every match (Ctrl+Enter)" onClick={() => replaceNow(true)}>Replace all</button>
              {replaced && <span className="sheet-find-count" role="status">{replaced}</span>}
            </div>
          )}
        </div>
      )}
      {hidden.size > 0 && (
        <p className="sheet-filter-note" role="status">
          <svg viewBox="0 0 20 20" aria-hidden="true"><path d="M4 5h12l-4.5 5.5V15l-3 1.5v-6z" /></svg>
          <span>{`Showing ${filterTo - hidden.size} of ${filterTo} rows`}</span>
          <button type="button" className="btn link" onClick={() => { keepFilters({}); grid.current?.focus(); }}>Clear filters</button>
        </p>
      )}
      {sheets.message && <p className="tasks-message" role="alert">{sheets.message}</p>}
      {notice && <p className="sheet-filter-note" role="status">{notice}</p>}
      {/* The grid and its charts: charts under the grid, or beside it when the page is wide. */}
      <div className="sheet-body" ref={setBodyEl} data-charts={!noSide && chartCount > 0 ? (chartsBeside ? 'beside' : 'below') : undefined} style={chartsBeside ? { ['--chart-w' as string]: `${chartW}px` } : undefined}>
      {showReview && !working && (
        <BesideChange grid={gridEl} at={[...changed].join()}>
          {noSide ? <DeskChange did={didWords} conversation={review.conversation} onKeep={keepAll} onUndo={discardAll} />
          : <ChangeBar floating who={`Mobius changed ${changed.size === 1 ? 'one cell' : `${changed.size} cells`} here`} why={review && <WhyThis conversation={review.conversation} />}
            onKeep={keepAll} onDiscard={discardAll} discardTitle="Put this sheet back as it was before that turn" keepTitle="Keep what Mobius changed in that turn" />}
        </BesideChange>
      )}
      <div
        className="sheet-scroll"
        ref={(el) => { grid.current = el; setGridEl(el); }}
        onMouseDown={() => setChosenChart(null)}
        tabIndex={0}
        role="grid"
        aria-label={data.sheet}
        aria-rowcount={height - hidden.size}
        aria-colcount={width}
        aria-multiselectable="true"
        style={cards ? { scrollPaddingRight: cardW + 32, ...(cardsFit ? {} : { paddingRight: cardW + 32 }) } : undefined}
        data-header={headerOn || undefined}
        data-freeze={freeze || undefined}
        onKeyDown={onGridKey}
        onCopy={(e) => { if (!edit) copyRange(sel, e); }}
        onCut={(e) => { if (!edit) { copyRange(sel, e); clearRange(sel); } }}
        onPaste={(e) => {
          if (edit) return;
          const text = e.clipboardData.getData('text/plain');
          if (text) { e.preventDefault(); pasteText(text); }
        }}
        onContextMenu={(e) => { if (edit) return; e.preventDefault(); setMenu({ x: e.clientX, y: e.clientY }); }}
      >
        <table className="sheet-table" style={{ width: 44 + Array.from({ length: width }, (_, c) => colWidth(c)).reduce((a, b) => a + b, 0) }}>
          <thead>
            <tr>
              <th className="sheet-corner" aria-label="Select all" onMouseDown={(e) => { e.preventDefault(); grid.current?.focus(); select({ r: 0, c: 0 }, dataEnd()); }} />
              {Array.from({ length: width }, (_, c) => (
                <th
                  key={c}
                  scope="col"
                  style={{ width: colWidth(c) }}
                  data-on={(c >= sel.c0 && c <= sel.c1) || undefined}
                  data-menu={colMenu?.c === c || undefined}
                  onMouseDown={(e) => { if (e.button !== 0) return; e.preventDefault(); grid.current?.focus(); const end = Math.max(used.rows - 1, height - 1); if (e.shiftKey) { setAnchor({ r: end, c: anchor.c }); setFocus({ r: 0, c }); } else select({ r: end, c }, { r: 0, c }); }}
                >
                  {columnName(c)}
                  <button
                    type="button"
                    className="sheet-col-more"
                    aria-label={`Column ${columnName(c)} options`}
                    aria-haspopup="menu"
                    aria-expanded={colMenu?.c === c}
                    tabIndex={-1}
                    onMouseDown={(e) => { e.preventDefault(); e.stopPropagation(); }}
                    onClick={(e) => {
                      grid.current?.focus();
                      select({ r: Math.max(used.rows - 1, height - 1), c }, { r: 0, c });
                      const r = e.currentTarget.getBoundingClientRect();
                      setColMenu({ c, x: r.left, y: r.bottom + 4 });
                    }}
                  >
                    <svg viewBox="0 0 12 12" aria-hidden="true"><path d="M3 4.5 6 7.5l3-3" /></svg>
                  </button>
                  <span className="sheet-col-resize" role="separator" aria-orientation="vertical" aria-label={`Width of column ${columnName(c)}`} onPointerDown={(e) => resizeFrom(c, e)} onDoubleClick={() => fitColumn(c)} onMouseDown={(e) => e.stopPropagation()} />
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {rows.flatMap((stretch, i) => 'gap' in stretch ? [
              <tr key={`gap${i}`} className="sheet-gap" aria-hidden="true"><td colSpan={width + 1} style={{ height: stretch.gap }} /></tr>,
            ] : rowsOf(stretch).map((r) => hidden.has(r) ? null : (
              <tr key={r} aria-rowindex={r + 1} data-height={heights[r] ? true : undefined} style={heights[r] ? { height: heights[r] } : undefined} className={headerOn && r === 0 ? 'sheet-header-row' : r === footerAt && r > 0 ? 'sheet-footer-row' : undefined}>
                <th
                  scope="row"
                  data-on={(r >= sel.r0 && r <= sel.r1) || undefined}
                  onMouseDown={(e) => { if (e.button !== 0) return; e.preventDefault(); grid.current?.focus(); const end = Math.max(width - 1, used.cols - 1); if (e.shiftKey) { setAnchor({ r: anchor.r, c: end }); setFocus({ r, c: 0 }); } else select({ r, c: end }, { r, c: 0 }); }}
                >
                  {r + 1}
                  <span className="sheet-row-resize" role="separator" aria-orientation="horizontal" aria-label={`Height of row ${r + 1}`} title="Drag to set the row’s height; double-click for the usual height" onPointerDown={(e) => resizeRowFrom(r, e)} onDoubleClick={() => setHeight(r, undefined)} onMouseDown={(e) => e.stopPropagation()} />
                </th>
                {Array.from({ length: width }, (_, c) => {
                  // A merged block is drawn as its top-left cell spanning the rest (unless a filter hides that row).
                  const block = blockAt.get(`${r}:${c}`);
                  const spans = block && !hidden.has(block.r0) ? block : undefined;
                  if (spans && (r !== spans.r0 || c !== spans.c0)) return null;
                  const r2 = spans ? spans.r1 : r;
                  const c2 = spans ? spans.c1 : c;
                  const rowSpan = spans ? Array.from({ length: spans.r1 - spans.r0 + 1 }, (_, i) => spans.r0 + i).filter((x) => !hidden.has(x)).length : 1;
                  const here = edit && edit.at.r === r && edit.at.c === c && edit.where === 'cell';
                  const isFocus = spans ? inRange(spans, focus.r, focus.c) : r === focus.r && c === focus.c;
                  const inSel = inRange(sel, r, c);
                  const value = shown(r, c);
                  const key = `${r}:${c}`;
                  const shadows: string[] = [];
                  if (!edit) shadows.push(...edges(sel, r, c, 'var(--sheet-mark)', 2, r2, c2));
                  else if (edit.at.r === r && edit.at.c === c) shadows.push(...edges({ r0: r, c0: c, r1: r2, c1: c2 }, r, c, 'var(--sheet-mark)', 2, r2, c2));
                  refs.forEach((g, i) => { if (inRange(g, r, c)) shadows.push(...edges(g, r, c, REF_COLORS[i % REF_COLORS.length]!, 2, r2, c2)); });
                  if (fillRange && inRange(fillRange, r, c)) shadows.push(...edges(fillRange, r, c, 'color-mix(in srgb, var(--sheet-mark) 55%, transparent)', 1.5, r2, c2));
                  const refAt = refs.findIndex((g) => inRange(g, r, c));
                  const paint = paints.get(key);
                  const ownStyle = data.styles?.[cellName(r, c)];
                  const own = cellLook(ownStyle);
                  const look: Record<string, string> = { ...own.vars, ...(paint ? paintStyle(paint) : {}) };
                  shadows.push(...own.shadows);
                  if (shadows.length) look.boxShadow = shadows.join(', ');
                  return (
                    <td
                      key={c}
                      role="gridcell"
                      colSpan={c2 > c ? c2 - c + 1 : undefined}
                      rowSpan={rowSpan > 1 ? rowSpan : undefined}
                      data-merged={spans ? rangeName(spans) : undefined}
                      aria-label={spans ? rangeName(spans) : cellName(r, c)}
                      data-comment-id={cellName(r, c)}
                      aria-selected={inSel}
                      data-focus={(isFocus && !edit) || undefined}
                      data-in={(inSel && multi && !isFocus && !edit) || undefined}
                      data-ref={refAt >= 0 ? refAt % REF_COLORS.length : undefined}
                      data-cell={key}
                      data-num={isFigure(value) || (r === 0 && numberHead[c]) || undefined}
                      data-table={(r < used.rows && c < used.cols) || undefined}
                      data-error={isError(value) || undefined}
                      data-formula={raw(r, c).startsWith('=') || undefined}
                      data-changed={showReview && (changed.has(key) || markedNew(r, c)) ? true : undefined}
                      data-match={matchKeys.has(key) || undefined}
                      data-rule={paint?.rule}
                      data-open={(protect && ownStyle?.open) || undefined}
                      {...own.attrs}
                      style={shadows.length || Object.keys(look).length ? look : undefined}
                      onMouseDown={(e) => {
                        if (e.button !== 0) { if (!inSel && !edit) select({ r, c }); return; }
                        if (edit && canPick()) { e.preventDefault(); drag.current = 'ref'; putRef({ r, c }, { r, c }); return; }
                        if (edit && !here) { commit(null); select({ r, c }); drag.current = 'select'; return; }
                        if (here) return;
                        if (e.shiftKey) setFocus({ r, c }); else select({ r, c });
                        drag.current = 'select';
                      }}
                      onMouseEnter={(e) => {
                        if (e.buttons !== 1) return;
                        if (drag.current === 'select') setFocus({ r, c });
                        else if (drag.current === 'ref' && pick) putRef(pick.from, { r, c });
                        else if (drag.current === 'fill') setFillTo(fillReach({ r, c }));
                      }}
                      onDoubleClick={() => { if (!edit && !locked([{ r, c }])) { select({ r, c }); setEdit({ at: { r, c }, text: raw(r, c), where: 'cell', caret: raw(r, c).length }); } }}
                    >
                      {here
                        ? <input ref={cellInput} className="sheet-cell-input" data-formula={edit.text.startsWith('=') ? true : undefined} style={{ width: Math.max(colWidth(c), textWidth(edit.text) + 24) }} aria-label={`Edit ${cellName(r, c)}`} value={edit.text} spellCheck={false} onChange={(e) => typed(e.target.value, caretOf(e.target))} onSelect={(e) => { const caret = caretOf(e.currentTarget); setEdit((v) => (v && v.caret !== caret ? { ...v, caret } : v)); }} onKeyDown={onEditorKey} onBlur={(e) => { if (e.relatedTarget !== barInput.current) commit(null); }} />
                        : ownStyle?.check
                          ? <input type="checkbox" className="sheet-check" tabIndex={-1} checked={isTicked(value)} aria-label={`${cellName(r, c)} ticked`}
                              onMouseDown={(e) => { e.stopPropagation(); select({ r, c }); }} onChange={(e) => void apply([{ row: r, col: c, text: e.target.checked ? 'TRUE' : 'FALSE' }])} />
                          : ownStyle?.pick
                            ? <span className="sheet-pick" data-off={(value !== '' && !ownStyle.pick.includes(value)) || undefined}>
                                {value !== '' && <span className="sheet-pick-chip">{display(r, c)}</span>}
                                <button type="button" className="sheet-pick-btn" tabIndex={-1} aria-label={`Choose ${cellName(r, c)}`} aria-haspopup="menu" title="Choose from the list (Alt+Down)"
                                  onMouseDown={(e) => { e.preventDefault(); e.stopPropagation(); select({ r, c }); }}
                                  onClick={(e) => { const b = e.currentTarget.closest('td')!.getBoundingClientRect(); setPickMenu({ r, c, x: b.left, y: b.bottom + 2 }); }}>
                                  <svg viewBox="0 0 12 12" aria-hidden="true"><path d="M3 4.5 6 7.5l3-3" /></svg>
                                </button>
                              </span>
                            : sparkAt(r, c) ?? display(r, c)}
                      {filters && headerOn && r === 0 && c < used.cols && !here && (
                        <button type="button" className="sheet-filter-btn" tabIndex={-1} aria-haspopup="dialog" data-active={(filters[c]?.length ?? 0) > 0 || undefined}
                          aria-label={`Filter ${shown(0, c) || columnName(c)}${(filters[c]?.length ?? 0) > 0 ? ', filtered' : ''}`} title={(filters[c]?.length ?? 0) > 0 ? 'Filtered (Alt+Down)' : 'Filter (Alt+Down)'}
                          onMouseDown={(e) => { e.preventDefault(); e.stopPropagation(); }}
                          onClick={(e) => { const b = e.currentTarget.getBoundingClientRect(); setFilterPop({ c, x: b.left, y: b.bottom + 4 }); }}>
                          <svg viewBox="0 0 20 20" aria-hidden="true"><path d="M4 5h12l-4.5 5.5V15l-3 1.5v-6z" /></svg>
                        </button>
                      )}
                      {!edit && r2 === sel.r1 && c2 === sel.c1 && (
                        <span className="sheet-fill" aria-hidden="true" title="Drag to fill" onMouseDown={(e) => { e.preventDefault(); e.stopPropagation(); drag.current = 'fill'; setFillTo(null); }} />
                      )}
                    </td>
                  );
                })}
              </tr>
            )))}
          </tbody>
        </table>
      </div>
      {pickOpen && (
        <SheetPickDialog range={rangeName(sel)} has={Boolean(data.styles?.[cellName(sel.r0, sel.c0)]?.pick)}
          start={data.styles?.[cellName(sel.r0, sel.c0)]?.pick ?? choicesIn(data.values, sel)}
          onSave={(choices) => { setPickOpen(false); void styleCells({ pick: choices }); grid.current?.focus(); }}
          onClose={() => { setPickOpen(false); grid.current?.focus(); }} />
      )}
      {pickMenu && (() => {
        const choices = data.styles?.[cellName(pickMenu.r, pickMenu.c)]?.pick ?? [];
        const now = shown(pickMenu.r, pickMenu.c);
        const put = (text: string) => { setPickMenu(null); void apply([{ row: pickMenu.r, col: pickMenu.c, text }]); grid.current?.focus(); };
        return <PointMenu x={pickMenu.x} y={pickMenu.y} label={`Choices for ${cellName(pickMenu.r, pickMenu.c)}`} onClose={(elsewhere) => { setPickMenu(null); if (!elsewhere) grid.current?.focus(); }}
          entries={[...choices.map((ch) => ({ label: ch, icon: check(ch === now), run: () => put(ch) })), ...(now ? [{ label: 'Clear', separated: true, run: () => put('') }] : [])]} />;
      })()}
      {pivotOpen && <SheetPivotDialog sheet={data.sheet} values={data.values} table={tableAround(data.cells, sel.r0, sel.c0)} onCreate={(_title, cells) => makePivot(cells)} onClose={() => { setPivotOpen(false); grid.current?.focus(); }} />}
      {compareOpen && <SheetCompareDialog sheet={data.sheet} values={data.values} table={withoutTotal(data.cells, tableAround(data.cells, sel.r0, sel.c0))} onCreate={(made) => sheets.addSheet(freshName('Comparison'), made)} onClose={() => { setCompareOpen(false); grid.current?.focus(); }} />}
      {namesOpen && <NameManagerDialog names={names} sheet={data.sheet} range={rangeName(sel)} onChange={sheets.setNames} onGo={goName}
        onClose={() => { setNamesOpen(false); grid.current?.focus(); }} />}
      {goalOpen && <GoalSeekDialog target={cellName(focus.r, focus.c)} onSeek={sheets.goalSeek}
        onKeep={(cell, text) => { const g = parseRange(cell); if (g) { void apply([{ row: g.r0, col: g.c0, text }]); select({ r: g.r0, c: g.c0 }); } }}
        onClose={() => { setGoalOpen(false); grid.current?.focus(); }} />}
      {rulesOpen && <SheetRulesDialog rules={data.rules ?? []} range={rangeName(sel)} onChange={sheets.setRules} onClose={() => { setRulesOpen(false); grid.current?.focus(); }} />}
      {filters && filterPop && createPortal(
        <FilterPop key={filterPop.c} x={filterPop.x} y={filterPop.y} label={shown(0, filterPop.c) || columnName(filterPop.c)}
          choices={filterChoices(data.values, filterPop.c, 1, filterTo)} hide={filters[filterPop.c] ?? []}
          onSort={(asc) => { sortBy(filterPop.c, asc); setFilterPop(null); grid.current?.focus(); }}
          onApply={(hide) => { setFilter(filterPop.c, hide); setFilterPop(null); grid.current?.focus(); }}
          onClose={() => { setFilterPop(null); grid.current?.focus(); }} />,
        document.body,
      )}
      {cards && <SheetChartCards charts={data.charts!} idOf={chartKey} fresh={newCharts} chosen={chosenChart} width={cardW} cells={data.cells} values={data.values} show={display} formats={formats} news={sheets.news}
        onChoose={setChosenChart} onLeave={() => { setChosenChart(null); grid.current?.focus(); }} />}
      {!noSide && chartCount > 0 && (
        <div className="sheet-charts" role="group" aria-label="Charts">
          {data.charts!.map((c) => {
            const drawn = chartData(c.range, data.values);
            const name = c.title || `${c.range} chart`;
            return (
              <figure key={chartKey(c)} className="sheet-chart" data-proposed={newCharts.has(chartKey(c)) || undefined} data-chosen={chosenChart === c.at || undefined}
                tabIndex={0} aria-label={`Chart: ${name}`} onClick={() => setChosenChart(c.at)}
                onKeyDown={(e) => { if (e.key === 'Escape') { setChosenChart(null); grid.current?.focus(); } else if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); setChosenChart(c.at); } }}>
                <figcaption>{name}</figcaption>
                {drawn ? <Chart label={name} kind={c.kind} categories={drawn.categories} series={drawn.series} height={200} proposed={newCharts.has(chartKey(c))} news={sheets.news} /> : <p className="note-empty">No numbers in {c.range} to draw.</p>}
              </figure>
            );
          })}
        </div>
      )}
      </div>
      {edit && popupAt && (fnMatches.length > 0 || fnHint) && createPortal(
        <div className="sheet-suggest" style={{ top: popupAt.bottom + 4, left: Math.min(popupAt.left, window.innerWidth - 300) }} onMouseDown={keep}>
          {fnMatches.length > 0
            ? (
              <ul role="listbox" aria-label="Functions">
                {fnMatches.map((f, i) => (
                  <li key={f.name} role="option" aria-selected={i === suggest % fnMatches.length} onMouseDown={(e) => { e.preventDefault(); putFunction(f.name); }}>
                    <b>{f.name}</b><span>{f.about}</span>
                  </li>
                ))}
              </ul>
            )
            : fnHint && <p className="sheet-hint" role="note"><b>{fnHint.name}</b>({fnHint.args}) <span>{fnHint.about}</span></p>}
        </div>,
        document.body,
      )}
      {menu && <PointMenu x={menu.x} y={menu.y} label="Cells" entries={cellEntries} onClose={() => setMenu(null)} />}
      {colMenu && <PointMenu x={colMenu.x} y={colMenu.y} label={`Column ${columnName(colMenu.c)}`} entries={columnEntries(colMenu.c)} onClose={() => setColMenu(null)} />}
      <SheetTabs sheets={sheets} charts={noSide && chartCount > 0 && !(cards && cardsFit) ? { count: chartCount, on: cards, flip: () => showCards(!cards) } : null}
        status={stats ? (noSide ? <SelectionStats stats={stats} narrow={bodyW < 700} /> : <SelectionStat stats={stats} />)
          : sums.length > 0 && bodyW >= 860 && <SheetSums all={sums} picked={sumsPicked} onPick={(id, show) => { const next = { ...sumsPicked, [id]: show }; setSumsPicked(next); writeKept(SUMS_KEY, place, next); }}
            more={sheets.canName ? [{ label: 'Name another cell…', run: () => setNamesOpen(true) }] : []} />} />
      {/* Format (the inspector's right panel, hidden until asked for): how the picked columns show their numbers, and
          whether the first row is a header. The same choices are in a column's menu. */}
      <PanelTab id="format" name={noSide ? 'Style' : 'Format'} shown={false} beside={null} title={chosenColumns}
        onSay={onSay && ((words) => onSay(`On the sheet, in ${rangeName(sel)}: "${words}". Leave the other cells as they are unless the change needs them.`))}>
        {noSide ? <SheetCard s={cellStyles} at={rangeName(sel).replace(':', ' to ')} format={formats[sel.c0] ?? 'auto'} onFormat={(f) => setFormat(sel.c0, sel.c1, f)} header={headerOn} onHeader={setHeaderRow} all={allStyle} onAll={setAllStyle} />
        : <div className="sheet-format">
          <h3 className="sheet-format-head">{sel.c0 === sel.c1 ? `Column ${columnName(sel.c0)}` : `Columns ${columnName(sel.c0)} to ${columnName(sel.c1)}`}</h3>
          <div role="radiogroup" aria-label="Number format" className="sheet-format-list">
            {NUMBER_FORMATS.map((f) => (
              <label key={f.id} className="sheet-format-row">
                <input type="radio" name="sheet-number-format" checked={(formats[sel.c0] ?? 'auto') === f.id} onChange={() => setFormat(sel.c0, sel.c1, f.id)} />
                <span>{f.label}</span><span className="sheet-format-example">{f.example}</span>
              </label>
            ))}
          </div>
          <label className="sheet-format-row sheet-format-header">
            <input type="checkbox" checked={headerOn} onChange={(e) => setHeaderRow(e.target.checked)} />
            <span>First row is a header</span>
          </label>
        </div>}
      </PanelTab>
      {showBar && (
        <CellSelectionBar grid={gridEl} at={`${sel.r1}:${sel.c0}`}>
          <button type="button" className="selection-btn" title="Copy the chosen cells (Ctrl+C)" onClick={back(() => copyRange(sel))}>Copy</button>
          {canQuick && <button type="button" className="selection-btn" title="Add them up, the total going under them" onClick={back(() => quick('SUM'))}>Sum</button>}
          <button type="button" className="selection-btn" title={`Sort by ${columnName(focus.c)}, smallest first`} onClick={back(() => sortBy(focus.c, true))}>Sort</button>
          {canChartSel && <button type="button" className="selection-btn" title={`A column chart of ${rangeName(toChart)}`} onClick={() => addChart('column')}>Chart</button>}
          <button type="button" className="selection-btn" title="Clear the chosen cells (Delete)" onClick={back(() => clearRange(sel))}>Clear</button>
          {onAsk && <button type="button" className="selection-btn" data-action="ask" title="Ask Mobius about these cells (Ctrl+Shift+J)" onClick={onAsk}>Ask Mobius</button>}
        </CellSelectionBar>
      )}
    </section>
  );
}

/**
 * A column's filter, as Excel's: sort it, or pick the values to show (each listed once, with a search over them and
 * Select all), then OK. The values left unticked are the ones hidden.
 */
function FilterPop({ x, y, label, choices, hide, onSort, onApply, onClose }: {
  x: number; y: number; label: string; choices: string[]; hide: readonly string[];
  onSort: (ascending: boolean) => void; onApply: (hide: string[]) => void; onClose: () => void;
}) {
  const [off, setOff] = useState(() => new Set(hide.filter((v) => choices.includes(v))));
  const [q, setQ] = useState('');
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const away = (e: MouseEvent) => { if (!box.current?.contains(e.target as Node)) onClose(); };
    window.addEventListener('mousedown', away);
    return () => window.removeEventListener('mousedown', away);
  }, [onClose]);
  const listed = q.trim() ? choices.filter((v) => v.toLowerCase().includes(q.trim().toLowerCase())) : choices;
  const allOn = listed.every((v) => !off.has(v));
  const flip = (v: string) => setOff((cur) => { const next = new Set(cur); if (next.has(v)) next.delete(v); else next.add(v); return next; });
  const flipAll = () => setOff((cur) => { const next = new Set(cur); listed.forEach((v) => { if (allOn) next.add(v); else next.delete(v); }); return next; });
  const none = choices.every((v) => off.has(v));
  return (
    <div ref={box} className="sheet-filter-pop" role="dialog" aria-label={`Filter ${label}`} style={{ top: y, left: Math.max(8, Math.min(x, window.innerWidth - 268)) }}
      onKeyDown={(e) => { if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); onClose(); } }}>
      <div className="sheet-filter-sorts">
        <button type="button" className="btn" onClick={() => onSort(true)}>Sort A to Z</button>
        <button type="button" className="btn" onClick={() => onSort(false)}>Sort Z to A</button>
      </div>
      <input type="search" className="sheet-filter-search" aria-label="Search values" placeholder="Search" value={q} autoFocus onChange={(e) => setQ(e.target.value)} />
      <ul className="sheet-filter-list" aria-label="Values to show">
        <li><label><input type="checkbox" checked={allOn} onChange={flipAll} />{q.trim() ? 'Select all shown' : 'Select all'}</label></li>
        {listed.map((v) => <li key={v}><label><input type="checkbox" checked={!off.has(v)} onChange={() => flip(v)} />{v}</label></li>)}
        {listed.length === 0 && <li className="sheet-filter-none">No values match.</li>}
      </ul>
      <div className="sheet-filter-bar">
        {hide.length > 0 && <button type="button" className="btn link" onClick={() => onApply([])}>Clear filter</button>}
        <span className="spacer" />
        <button type="button" className="btn" onClick={onClose}>Cancel</button>
        <button type="button" className="btn primary" disabled={none} title={none ? 'Pick at least one value to show' : undefined} onClick={() => onApply([...off])}>OK</button>
      </div>
    </div>
  );
}
