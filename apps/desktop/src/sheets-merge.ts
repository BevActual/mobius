import { parseRange, rangeName, type Range } from './sheets-view';

/**
 * Merged cells (`view.merges` in the workbook, Excel's `<mergeCells>`): a block of cells shown as one, its top-left
 * cell holding what it says. The other cells keep what they held, out of sight, so unmerging gives it back.
 */

const overlaps = (a: Range, b: Range) => a.r0 <= b.r1 && b.r0 <= a.r1 && a.c0 <= b.c1 && b.c0 <= a.c1;
const oneCell = (g: Range) => g.r0 === g.r1 && g.c0 === g.c1;

/** The blocks in a view, as ranges: real blocks only, none overlapping one before it. */
export function parseMerges(list: readonly string[] | undefined): Range[] {
  const out: Range[] = [];
  for (const text of list ?? []) {
    const g = parseRange(text);
    if (g && !oneCell(g) && !out.some((k) => overlaps(k, g))) out.push(g);
  }
  return out;
}

export const mergeNames = (blocks: readonly Range[]): string[] => blocks.map(rangeName);

/** Every cell of every block, to its block ("r:c"). */
export function mergeMap(blocks: readonly Range[]): Map<string, Range> {
  const map = new Map<string, Range>();
  for (const g of blocks) for (let r = g.r0; r <= g.r1; r++) for (let c = g.c0; c <= g.c1; c++) map.set(`${r}:${c}`, g);
  return map;
}

/** A selection grown to take in whole every block it touches, as a spreadsheet does. */
export function grow(sel: Range, blocks: readonly Range[]): Range {
  let g = sel;
  for (let changed = true; changed;) {
    changed = false;
    for (const b of blocks) {
      if (!overlaps(g, b)) continue;
      const n = { r0: Math.min(g.r0, b.r0), c0: Math.min(g.c0, b.c0), r1: Math.max(g.r1, b.r1), c1: Math.max(g.c1, b.c1) };
      if (n.r0 !== g.r0 || n.c0 !== g.c0 || n.r1 !== g.r1 || n.c1 !== g.c1) { g = n; changed = true; }
    }
  }
  return g;
}

/** The blocks with the selection merged into one: the blocks inside it go into it. */
export function merged(blocks: readonly Range[], sel: Range): Range[] {
  const g = grow(sel, blocks);
  return oneCell(g) ? [...blocks] : [...blocks.filter((b) => !overlaps(b, g)), g];
}

/** The blocks with every one the selection touches split back into cells. */
export const unmerged = (blocks: readonly Range[], sel: Range): Range[] => blocks.filter((b) => !overlaps(b, sel));

/** Whether the selection touches a block. */
export const touchesMerge = (blocks: readonly Range[], sel: Range): boolean => blocks.some((b) => overlaps(b, sel));

/** Where an arrow key goes from a cell: past the far edge of the block the cell is in. */
export function stepFrom(at: { r: number; c: number }, dr: number, dc: number, map: Map<string, Range>): { r: number; c: number } {
  const g = map.get(`${at.r}:${at.c}`);
  const to = g ? { r: dr > 0 ? g.r1 + 1 : dr < 0 ? g.r0 - 1 : at.r, c: dc > 0 ? g.c1 + 1 : dc < 0 ? g.c0 - 1 : at.c } : { r: at.r + dr, c: at.c + dc };
  // Landing in another block lands on its top-left cell.
  const there = map.get(`${to.r}:${to.c}`);
  return there ? { r: there.r0, c: there.c0 } : to;
}

/**
 * The blocks after a row or column is put in or taken out at `at`: blocks past it move, a block across it grows or
 * shrinks, and one that shrinks to a single cell is no block any more.
 */
export function shiftMerges(blocks: readonly Range[], what: 'row' | 'column', at: number, insert: boolean): Range[] {
  const out: Range[] = [];
  for (const g of blocks) {
    const [lo, hi] = what === 'row' ? [g.r0, g.r1] : [g.c0, g.c1];
    let [a, b] = [lo, hi];
    if (insert) { if (at <= lo) { a += 1; b += 1; } else if (at <= hi) b += 1; } else if (at < lo) { a -= 1; b -= 1; } else if (at <= hi) b -= 1;
    const n = what === 'row' ? { ...g, r0: a, r1: b } : { ...g, c0: a, c1: b };
    if (b >= a && !(n.r0 === n.r1 && n.c0 === n.c1)) out.push(n);
  }
  return out;
}

/** Sizes kept by row or column number (heights, widths) after one is put in or taken out at `at`. */
export function shiftSizes(sizes: Readonly<Record<string, number>>, at: number, insert: boolean): Record<string, number> {
  const out: Record<string, number> = {};
  for (const [k, v] of Object.entries(sizes)) {
    const i = Number(k);
    if (i < at) out[i] = v;
    else if (insert) out[i + 1] = v;
    else if (i > at) out[i - 1] = v;
  }
  return out;
}
