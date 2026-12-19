/**
 * Word wrap for the code editor (View › Word wrap, Alt+Z): a line longer than the view is drawn on several rows, broken
 * after a space or a punctuation mark where it can be, else at the edge. Each row of a line starts at the line's own
 * left edge; the text is not changed.
 */
import { cursor, normalize, selFrom, selTo, visualCol, colAt, type DocState } from './code-doc';

export const WRAP_KEY = 'mobius.code.wordWrap';

/** Whether word wrap is on (kept on this computer for every project). */
export function readWrap(): boolean {
  try { return window.localStorage.getItem(WRAP_KEY) === '1'; } catch { return false; }
}
export function keepWrap(on: boolean): void {
  try { if (on) window.localStorage.setItem(WRAP_KEY, '1'); else window.localStorage.removeItem(WRAP_KEY); } catch { /* Not kept. */ }
}

/** Where `char` may end a row: after a space or one of these, so `a.b(c, d)` breaks at a sensible place. */
const BREAK_AFTER = new Set([' ', '\t', ',', ';', '.', '(', '[', '{', ')', ']', '}', '-', '/', '|', '&', '+', '=', ':', '?', '>']);

/**
 * The places (character offsets in the line) where its second, third... rows start, for a view `cap` character cells
 * wide; none when it fits. A row is never left empty: a word longer than the view is cut at the edge.
 */
export function wrapBreaks(line: string, cap: number, tab = 2): number[] {
  const out: number[] = [];
  if (cap < 1 || !Number.isFinite(cap)) return out;
  let rowStart = 0;
  let x = 0;
  let lastBreak = -1;
  for (let i = 0; i < line.length; i += 1) {
    const w = line[i] === '\t' ? tab - (visualCol(line, i, tab) % tab) : 1;
    if (x + w > cap && i > rowStart) {
      const at = lastBreak > rowStart ? lastBreak : i;
      out.push(at);
      rowStart = at;
      lastBreak = -1;
      x = visualCol(line, i, tab) - visualCol(line, at, tab);
    }
    x += w;
    if (BREAK_AFTER.has(line[i]!)) lastBreak = i + 1;
  }
  return out;
}

/** Which of a line's rows a place in it is on (0 for the first). A place at a break starts the next row. */
export function segmentOf(breaks: readonly number[] | undefined, col: number): number {
  if (!breaks) return 0;
  let n = 0;
  while (n < breaks.length && breaks[n]! <= col) n += 1;
  return n;
}

/** The first place of a line's row `seg`. */
export const segmentStart = (breaks: readonly number[] | undefined, seg: number): number => (seg <= 0 || !breaks ? 0 : breaks[seg - 1] ?? 0);

/** The rows of the view, top to bottom: each is part of a line, from `from` up to `to` (text offsets). */
export interface RowLayout {
  /** How many rows there are. */
  count: number;
  /** The row a place in the text is on. */
  rowOf(pos: number): number;
  /** Row `row`'s part of the text; `last` when it is its line's last row. */
  row(row: number): { from: number; to: number; last: boolean } | null;
}

/**
 * Up or down `by` rows, as moveV does by lines, keeping to the screen column each cursor was aiming for (within its row).
 * On a row that is not its line's last, the cursor stops before the row's end, so it stays on that row.
 */
export function moveRows(state: DocState, by: number, extend: boolean, goals: readonly (number | null)[], tab: number, layout: RowLayout): { state: DocState; goals: number[] } {
  const { text } = state;
  const kept: number[] = [];
  const sels = state.sels.map((s, i) => {
    const r = layout.rowOf(s.head);
    const here = layout.row(r);
    const goal = goals[i] ?? (here ? visualCol(text.slice(here.from, here.to), s.head - here.from, tab) : 0);
    kept.push(goal);
    const target = r + by;
    let head: number;
    if (target < 0) head = 0;
    else if (target >= layout.count) head = text.length;
    else {
      const row = layout.row(target)!;
      const part = text.slice(row.from, row.to);
      const col = colAt(part, goal, tab);
      head = row.from + (row.last ? col : Math.min(col, Math.max(0, part.length - 1)));
    }
    if (!extend && s.anchor !== s.head && Math.abs(by) === 1) {
      const edge = by < 0 ? selFrom(s) : selTo(s);
      if (edge !== s.head) return cursor(head);
    }
    return extend ? { anchor: s.anchor, head } : cursor(head);
  });
  const n = normalize(sels, state.primary);
  return { state: { ...state, sels: n.sels, primary: n.primary }, goals: kept.slice(0, n.sels.length) };
}

/** A line's coloured pieces cut to the part from `a` to `b` (character offsets in the line). */
export function sliceTokens<T extends { t: string }>(tokens: readonly T[], a: number, b: number): T[] {
  const out: T[] = [];
  let at = 0;
  for (const tok of tokens) {
    const end = at + tok.t.length;
    if (end > a && at < b) out.push({ ...tok, t: tok.t.slice(Math.max(0, a - at), Math.min(tok.t.length, b - at)) });
    at = end;
    if (at >= b) break;
  }
  return out;
}
