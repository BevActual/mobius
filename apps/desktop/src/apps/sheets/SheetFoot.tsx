import { useState, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { Menu, type MenuEntry } from '../../ui';
import { ContextMenu } from '../../common/basics/ContextMenu';
import type { SheetsState } from './useSheets';
import { shownSums, type FootSum } from './sheets-says';
import { statNumber, type selectionStats } from './sheets-view';

type StatId = 'sum' | 'average' | 'count' | 'min' | 'max';
const STAT_KEY = 'mobius.sheets.stat';
const STATS: readonly { id: StatId; label: string }[] = [{ id: 'sum', label: 'Sum' }, { id: 'average', label: 'Average' }, { id: 'count', label: 'Count' }, { id: 'min', label: 'Min' }, { id: 'max', label: 'Max' }];
const readStat = (): StatId => { try { const v = window.localStorage.getItem(STAT_KEY); return STATS.some((x) => x.id === v) ? (v as StatId) : 'sum'; } catch { return 'sum'; } };

/** The selection's one figure at the right of the tabs, as every spreadsheet shows it: Sum unless another was picked,
 *  and a click offers the others. With no numbers in it, only how many cells hold something. */
export function SelectionStat({ stats }: { stats: ReturnType<typeof selectionStats> }) {
  const [stat, setStat] = useState<StatId>(readStat);
  const valueOf = (id: StatId) => (id === 'count' ? String(stats.count) : (stats.say ?? statNumber)(stats[id]));
  if (stats.numbers === 0) return <span className="sheet-stat">Count <b>{stats.count}</b></span>;
  const pick = (id: StatId) => { setStat(id); try { window.localStorage.setItem(STAT_KEY, id); } catch { /* kept for now */ } };
  const label = STATS.find((x) => x.id === stat)!.label;
  return (
    <Menu label="Selection figure" entries={STATS.map((x) => ({ label: `${x.label}  ${valueOf(x.id)}`, checked: x.id === stat, run: () => pick(x.id) }))}
      trigger={<button type="button" className="sheet-stat" title="Show another figure for the selection">{label} <b>{valueOf(stat)}</b></button>} />
  );
}

const SHOWN_KEY = 'mobius.sheets.stats';
const readShown = (): StatId[] => { try { const v = JSON.parse(window.localStorage.getItem(SHOWN_KEY) ?? 'null') as unknown; if (Array.isArray(v)) return STATS.filter((x) => v.includes(x.id)).map((x) => x.id); } catch { /* the usual ones */ } return ['sum', 'average', 'count']; };

/** With the Desk on: the figures of the chosen cells side by side, those the person ticked. `narrow` leaves the first. */
export function SelectionStats({ stats, narrow }: { stats: ReturnType<typeof selectionStats>; narrow: boolean }) {
  const [on, setOn] = useState<StatId[]>(readShown);
  if (stats.numbers === 0) return <span className="sheet-stat">Count <b>{stats.count}</b></span>;
  const valueOf = (id: StatId) => (id === 'count' ? String(stats.count) : (stats.say ?? statNumber)(stats[id]));
  const flip = (id: StatId) => {
    const next = on.includes(id) ? on.filter((x) => x !== id) : STATS.filter((x) => x.id === id || on.includes(x.id)).map((x) => x.id);
    // One always shows: with none there would be nothing to press to get them back.
    if (next.length === 0) return;
    setOn(next);
    try { window.localStorage.setItem(SHOWN_KEY, JSON.stringify(next)); } catch { /* kept for now */ }
  };
  return (
    <Menu label="Selection figures" align="end" entries={STATS.map((x) => ({ label: `${x.label}  ${valueOf(x.id)}`, checked: on.includes(x.id), run: () => flip(x.id) }))}
      trigger={<button type="button" className="sheet-stat" title="Choose the figures shown for the selection">{STATS.filter((x) => on.includes(x.id)).slice(0, narrow ? 1 : undefined).map((x) => <span key={x.id}>{x.label} <b>{valueOf(x.id)}</b></span>)}</button>} />
  );
}

/** With the Desk on and nothing in particular chosen: the sheet's own sums (sheets-says.ts), those the person ticked. */
export function SheetSums({ all, picked, onPick, more }: { all: readonly FootSum[]; picked: Readonly<Record<string, boolean>>; onPick: (id: string, show: boolean) => void; more: readonly MenuEntry[] }) {
  const on = shownSums(all, picked);
  return (
    <Menu label="Sums at the foot" align="end" entries={[...all.map((x) => ({ label: `${x.label}  ${x.text}`, checked: on.includes(x), run: () => onPick(x.id, !on.includes(x)) })), ...more.map((e, i) => (i === 0 ? { ...e, separated: true } : e))]}
      trigger={<button type="button" className="sheet-stat" title="Choose the sums shown here">{on.length ? on.map((x) => <span key={x.id}>{x.label} <b>{x.text}</b></span>) : <span>Sums</span>}</button>} />
  );
}

const chartIcon = <svg viewBox="0 0 20 20" aria-hidden="true"><path d="M4 16V9M8.5 16V5M13 16v-5M3 16.5h14" /></svg>;
/** The workbook's sheets at the foot, and what stands beside them there. */
export function SheetTabs({ sheets, status, charts }: { sheets: SheetsState; status: ReactNode; /** The charts the grid has no room beside it for: a press shows them over it. */ charts: { count: number; on: boolean; flip: () => void } | null }) {
  const data = sheets.data!;
  const [renaming, setRenaming] = useState<string | null>(null);
  const [name, setName] = useState('');
  const [confirm, setConfirm] = useState<string | null>(null);
  const [menu, setMenu] = useState<{ sheet: string; x: number; y: number } | null>(null);
  const rename = (s: string) => { setRenaming(s); setName(s); };
  return (
    <div className="sheet-foot">
      <div className="sheet-tabs" role="tablist" aria-label="Sheets">
        {data.sheets.map((s) => (renaming === s ? (
          <form key={s} onSubmit={(e) => { e.preventDefault(); setRenaming(null); if (name.trim() && name.trim() !== s) void sheets.renameSheet(s, name.trim()); }}>
            <input autoFocus className="sheet-tab-name" aria-label="Sheet name" value={name} maxLength={60} onChange={(e) => setName(e.target.value)} onBlur={() => setRenaming(null)} onKeyDown={(e) => { if (e.key === 'Escape') setRenaming(null); }} />
          </form>
        ) : (
          <span key={s} className="sheet-tab-wrap" data-current={s === data.sheet || undefined}>
            <button type="button" role="tab" aria-selected={s === data.sheet} className="sheet-tab" onClick={() => void sheets.open(data.workbook, s)} onDoubleClick={() => rename(s)}
              onContextMenu={(e) => { e.preventDefault(); setMenu({ sheet: s, x: e.clientX, y: e.clientY }); }}>{s}{s === data.sheet && data.view?.protect && <svg className="sheet-tab-lock" viewBox="0 0 16 16" role="img" aria-label="Protected"><title>Protected: its cells can’t be changed</title><path d="M4.5 7.5h7v5.5h-7zM6 7.5V5.5a2 2 0 0 1 4 0v2" /></svg>}</button>
            <button type="button" className="sheet-tab-more" aria-label={`More for ${s}`} title="More"
              onClick={(e) => { const r = e.currentTarget.getBoundingClientRect(); setMenu({ sheet: s, x: r.left, y: r.top - 4 }); }}>
              <svg viewBox="0 0 16 16" aria-hidden="true"><circle cx="4" cy="8" r="1" /><circle cx="8" cy="8" r="1" /><circle cx="12" cy="8" r="1" /></svg>
            </button>
          </span>
        )))}
        <button type="button" className="sheet-tab-add" aria-label="New sheet" title="New sheet" onClick={() => void sheets.addSheet(`Sheet ${data.sheets.length + 1}`)}>
          <svg viewBox="0 0 20 20" aria-hidden="true"><path d="M10 5v10M5 10h10" /></svg>
        </button>
        {confirm && data.sheets.includes(confirm) && (
          <span className="sheet-tab-confirm" role="alertdialog" aria-label={`Delete ${confirm}?`}>
            <span>Delete “{confirm}” and its cells?</span>
            <button type="button" className="btn" autoFocus onClick={() => setConfirm(null)}>Cancel</button>
            <button type="button" className="btn danger" onClick={() => { const s = confirm; setConfirm(null); void sheets.removeSheet(s); }}>Delete</button>
          </span>
        )}
        {menu && createPortal(
          <ContextMenu x={menu.x} y={menu.y} label={menu.sheet} onClose={() => setMenu(null)} items={[
            { action: 'open', label: 'Open', run: () => void sheets.open(data.workbook, menu.sheet) },
            { action: 'rename', label: 'Rename…', run: () => rename(menu.sheet) },
            ...(sheets.canDuplicate ? [{ action: 'duplicate' as const, label: 'Duplicate', run: () => void sheets.duplicateSheet(menu.sheet) }] : []),
            ...(sheets.canMove ? [
              { action: 'move' as const, label: 'Move left', disabled: data.sheets.indexOf(menu.sheet) <= 0, run: () => void sheets.moveSheet(menu.sheet, data.sheets.indexOf(menu.sheet) - 1) },
              { label: 'Move right', disabled: data.sheets.indexOf(menu.sheet) >= data.sheets.length - 1, run: () => void sheets.moveSheet(menu.sheet, data.sheets.indexOf(menu.sheet) + 1) },
            ] : []),
            { action: 'delete', label: 'Delete sheet…', danger: true, separated: true, disabled: data.sheets.length <= 1, run: () => setConfirm(menu.sheet) },
          ]} />,
          document.body,
        )}
      </div>
      {charts && <button type="button" className="sheet-charts-btn" aria-pressed={charts.on} onClick={charts.flip}>{chartIcon}{charts.count === 1 ? '1 chart' : `${charts.count} charts`}</button>}
      {status && <div className="sheet-status" role="status" aria-label="Selection">{status}</div>}
    </div>
  );
}
