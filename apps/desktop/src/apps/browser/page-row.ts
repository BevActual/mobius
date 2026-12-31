/**
 * What fits in the bar's row of pages (PageRow.tsx): the open page is the address and always there; the others stand
 * beside it as long as there is room, and past that the list under the name has them all.
 */
export interface RowFit {
  /** How many of the other pinned pages, and of the other pages, stand in the row. */
  pinned: number;
  open: number;
  /** Some are left out, so the row says how many pages there are and opens the list. */
  folded: boolean;
  /** Too small for anything but the address. */
  small: boolean;
}

/** The least room for each, in pixels: the address, a page with its name, a pinned page, and a button at the end. */
const ADDRESS = 300, PAGE = 104, PIN = 38, BUTTON = 38;
/** Below this the row is the address and the number of pages. */
export const SMALL_ROW = 470;

export function fitPages(room: number, pinned: number, open: number): RowFit {
  if (room < SMALL_ROW) return { pinned: 0, open: 0, folded: pinned + open > 0, small: true };
  const free = room - ADDRESS - BUTTON;
  if (pinned * PIN + open * PAGE <= free) return { pinned, open, folded: false, small: false };
  // The number of pages takes a button's room, then pinned pages up to half of the rest when there are others too.
  const left = free - BUTTON;
  const pins = Math.max(0, Math.min(pinned, Math.floor((open > 0 ? left / 2 : left) / PIN)));
  return { pinned: pins, open: Math.max(0, Math.min(open, Math.floor((left - pins * PIN) / PAGE))), folded: true, small: false };
}

/** Which `count` of the others to show: those nearest the open page, which stands before the one at `at`, in their order. */
export function nearest<T>(others: readonly T[], at: number, count: number): { before: T[]; after: T[] } {
  const start = Math.max(0, Math.min(at - Math.floor(count / 2), others.length - count));
  return { before: others.slice(start, Math.min(at, start + count)), after: others.slice(Math.max(at, start), start + count) };
}
