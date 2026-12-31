import { useCallback, useEffect, useRef, useState, type CSSProperties } from 'react';
import type { CellChange, MadeWhatIf, SheetWhatIf } from '@mobius/shared';
import { useMadeWorld, usePlace } from './made-data';
import { moneyWords, openOf, stepFor } from './made-format';
import { systemLocale } from '../time/dates';

/**
 * A workbook's column as bars that can be dragged (docs/design/made-for-you.md). Each number tried is worked out by the
 * workbook's own formulas (Sheets::what_if), and nothing in it changes until the person presses for it.
 */

/** Room beyond the longest bar, so that any can be dragged further. */
const ROOM = 1.25;

/** The bars with `moves` tried, live: read again when the workbook changes. The last asked for is the one shown. */
function useWhatIf(ask: MadeWhatIf, moves: ReadonlyMap<number, number>) {
  const [got, setGot] = useState<SheetWhatIf | null>(null);
  const [rest, setRest] = useState<SheetWhatIf | null>(null);
  const [problem, setProblem] = useState('');
  const turn = useRef(0);
  const { at } = usePlace(ask.sheet), to = openOf(at ?? ask.sheet);
  const workbook = to && 'target' in to && to.target.app === 'sheets' ? to.target.workbook : '', sheet = to && 'target' in to && to.target.app === 'sheets' ? to.target.sheet : '';
  const load = useCallback(async () => {
    const api = window.mobius.sheets;
    if (!api?.whatIf || !workbook) { setProblem('This what-if can’t be shown here.'); return; }
    const mine = ++turn.current;
    const asked = { values: ask.values, ...(ask.change ? { change: ask.change } : {}), ...(ask.limit ? { limit: ask.limit } : {}) };
    const now = await api.whatIf(workbook, sheet, asked, [...moves]).catch(() => null);
    if (mine !== turn.current) return;
    if (!now || 'ok' in now) { setProblem(`${workbook} can’t be read as it was: ${now ? now.message : 'it did not answer'}`); return; }
    setProblem('');
    setGot(now);
    if (moves.size === 0) setRest(now);
  }, [workbook, sheet, ask.values, ask.change, ask.limit, moves]);
  useEffect(() => { void load(); }, [load]);
  useEffect(() => window.mobius.sheets?.onChanged((c) => { if (c.workbook === null || c.workbook === workbook) void load(); }), [load, workbook]);
  return { got, rest, problem, workbook, sheet };
}

const NONE: ReadonlyMap<number, number> = new Map();

export function WhatIfPart({ ask }: { ask: MadeWhatIf }) {
  const { open } = useMadeWorld();
  const [moves, setMoves] = useState(NONE);
  const { got, rest, problem, workbook, sheet } = useWhatIf(ask, moves);
  /** What was put in the workbook, for Undo; or why it couldn't be. */
  const [done, setDone] = useState<{ said: string; undo?: { cells: CellChange[]; version: string } } | null>(null);
  if (problem) return <p className="made-line">{problem}</p>;
  if (!got) return null;
  const base = rest ?? got;
  const say = (n: number | null, format: string | null) => (n === null ? '' : format === 'percent' ? n.toLocaleString(systemLocale(), { style: 'percent', maximumFractionDigits: 2 }) : format === 'currency' || got.money ? moneyWords(n, got.money ?? '$') : n.toLocaleString(systemLocale(), { maximumFractionDigits: 2 }));
  const cost = (n: number | null) => say(n, got.format);
  const scale = Math.max(...base.rows.map((r) => r.value), 1) * ROOM;
  const move = (row: number, to: number) => { setDone(null); setMoves((was) => new Map(was).set(row, to)); };
  const put = async (cells: CellChange[], version: string, said: string, back?: CellChange[]) => {
    const now = await window.mobius.sheets?.set(workbook, sheet, cells, version).catch(() => null);
    if (!now || 'ok' in now) { setDone({ said: now && 'conflict' in now && now.conflict ? `${workbook} changed meanwhile. Look at the numbers and press again.` : `${workbook} could not be changed${now ? `: ${now.message}` : '.'}` }); return; }
    setMoves(NONE);
    setDone({ said, ...(back ? { undo: { cells: back, version: now.version } } : {}) });
  };
  const total = got.total?.value ?? null, limit = got.limit?.value ?? null, left = total !== null && limit !== null ? limit - total : null;
  const tried = got.cells.length > 0;
  const moved = got.rows.flatMap((r) => (moves.has(r.row) && r.behind ? [`${r.name}: ${r.behind.name.toLowerCase()} ${say(r.behind.value, r.behind.format)}`] : []));
  const what = moved.length > 1 ? `${moved.length} numbers tried` : moved[0] ?? '';
  return (
    <div className="made-try">
      <button type="button" className="made-more" title="Open in Sheets" onClick={() => open({ app: 'sheets', workbook, sheet })}>{workbook} · {got.values}</button>
      {total !== null && <p className="made-until" aria-live="polite"><b>{cost(total)}</b>{left !== null && got.limit && <span data-over={left < 0 || undefined}>{left < 0 ? `${cost(-left)} over` : `${cost(left)} left`} · {got.limit.name} {cost(limit)}</span>}</p>}
      <ul className="made-bars">
        {got.rows.map((r) => {
          const was = base.rows.find((b) => b.row === r.row) ?? r, behind = was.behind;
          // The number behind the bar that would fill the track.
          const top = !behind || behind.value === null ? 0 : was.value > 0 ? (behind.value * scale) / was.value : behind.value === was.value ? scale : 0;
          const step = stepFor(top / ROOM);
          // What was moved to, at once: the workbook answers a moment later.
          const now = moves.get(r.row) ?? r.behind?.value ?? 0;
          return (
            <li key={r.row} style={{ '--at': `${Math.min(100, Math.max(0, (100 * r.value) / scale))}%` } as CSSProperties} data-moved={moves.has(r.row) || undefined}>
              <span className="made-bar-name" title={r.name}>{r.name}</span>
              <span className="made-try-bar">
                <span aria-hidden="true" />
                {top > 0 && <input type="range" min={0} max={top} step={step} value={now} aria-label={`${r.name}: ${behind!.name}`} aria-valuetext={say(now, behind!.format)} title="Drag to try another number" onChange={(e) => move(r.row, Math.round(Number(e.target.value) / step) * step)} />}
              </span>
              <span className="made-try-value">{cost(r.value)}</span>
            </li>
          );
        })}
        {got.rest && <li><span className="made-bar-name">{got.rest.count} more</span><span className="made-try-bar" /><span className="made-try-value">{cost(got.rest.value)}</span></li>}
      </ul>
      {/* Its room is kept before anything is tried, so that the bars stay under the pointer that lets one go. */}
      {base.rows.some((r) => r.behind) && (
        <div className="made-pick-foot made-try-foot" data-idle={!tried || undefined}>
          {!tried && <p className="made-line" role={done ? 'status' : undefined}>{done ? done.said : 'Drag a bar to try another number.'}{done?.undo && <> <button type="button" className="made-more" onClick={() => void put(done.undo!.cells, done.undo!.version, `${workbook} is as it was.`)}>Undo</button></>}</p>}
          {tried && <p className="made-line" role={done ? 'status' : undefined}>{done ? done.said : <>{what}. {got.protected ? `This sheet is protected, so it can’t be put in ${workbook}.` : `${workbook} stays as it is until you say.`}</>}</p>}
          <span className="made-try-buttons">
            <button type="button" className="made-button" disabled={!tried} onClick={() => setMoves(NONE)}>Put back</button>
            {!got.protected && <button type="button" className="made-button" data-first disabled={!tried} onClick={() => void put(got.cells.map(({ row, col, text }) => ({ row, col, text })), got.version, `Put in ${workbook}.`, got.cells.map(({ row, col, was }) => ({ row, col, text: was })))}>Put it in {workbook}</button>}
          </span>
        </div>
      )}
    </div>
  );
}
