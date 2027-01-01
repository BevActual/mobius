import type { CellChange, SheetLost, SheetStyles } from '@mobius/shared';
import type { BroughtSheets } from '../../common/between/hand-table';
import { KeptSteps } from '../../review/kept-steps';
import { onSheetElse, onSheetWritten, type SheetElse } from './useSheets';
import { cellName } from './sheets-view';

/** One step to undo: cells as they were and became, or a row or column put in or taken out (with what it held). */
export type Step = { kind: 'cells'; before: CellChange[]; after: CellChange[] } | { kind: 'styles'; before: SheetStyles; after: SheetStyles } | { kind: 'shift'; what: 'row' | 'column'; at: number; insert: boolean; held: CellChange[]; /** The references it broke, told once it is done. */ lost?: SheetLost } | { kind: 'brought'; what: BroughtSheets };
export interface Steps { undo: Step[]; redo: Step[] }

/** Each sheet's undo and redo, kept while Mobius is open (kept-steps.ts), so its work tab brings them back. */
export const SHEET_STEPS = new KeptSteps<Steps>();
onSheetWritten((got) => SHEET_STEPS.wrote(`${got.workbook}/${got.sheet}`, got.version));

/**
 * These cells were changed somewhere else, so no step may put an older value over them unasked: when one would, or when
 * rows or columns moved in between so it can't be told, the steps go. `but` is the one being made, which stays.
 */
export function letGo(steps: Steps, changed: ReadonlySet<string>, but?: Step): void {
  const over = (s: Step) => s.kind === 'shift' || (s.kind === 'cells' && s.before.some((c) => changed.has(`${c.row}:${c.col}`)));
  if (changed.size === 0 || ![...steps.undo, ...steps.redo].some((s) => s !== but && over(s))) return;
  const stays = (s: Step) => s === but || s.kind === 'brought';
  steps.undo = steps.undo.filter(stays);
  steps.redo = steps.redo.filter(stays);
}
onSheetElse((place, changed) => letGo(SHEET_STEPS.get(place, () => ({ undo: [], redo: [] })), changed));

/**
 * A step went over values changed somewhere else that the person had not seen: they become the step's other side, so
 * one Undo (or Redo, when it was an Undo that went over them) brings them back. What to say about it.
 */
export function holdTheirs(steps: Steps, step: Step & { kind: 'cells' }, back: boolean, { changed, theirs }: SheetElse): string | null {
  letGo(steps, changed, step);
  // Let go itself, when the sheet was read again just before it was written.
  const list = back ? steps.redo : steps.undo;
  if (!list.includes(step)) list.push(step);
  const first = theirs[0];
  if (!first) return null;
  const side = back ? 'after' : 'before';
  const at = new Map(theirs.map((c) => [`${c.row}:${c.col}`, c]));
  step[side] = step[side].map((c) => at.get(`${c.row}:${c.col}`) ?? c);
  const again = `${back ? 'Redo' : 'Undo'} brings ${theirs.length === 1 ? 'that' : 'those values'} back.`;
  if (theirs.length > 1) return `${theirs.length} of these cells were changed somewhere else meanwhile. ${again}`;
  const text = first.text.length > 40 ? `${first.text.slice(0, 39).trimEnd()}…` : first.text;
  return `${cellName(first.row, first.col)} was ${text ? `changed to “${text}”` : 'emptied'} somewhere else meanwhile. ${again}`;
}
