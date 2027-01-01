/** Opening a sheet at the cells asked for: a widget of kept cells leads back to those cells. */
const SHOW_CELLS = 'mobius:sheet-cells';
/** One nobody took by then (the sheet is gone) is not for whatever opens later. */
const WAITS_MS = 5000;
let waiting: { place: string; range: string; at: number } | null = null;

/** Asks for the cells of `of` ("sheets/Trip/Costs!B2:C4"). The sheet takes them once it is open, or at once when it is. */
export function landOnCells(of: string, now = Date.now()): void {
  const cut = of.lastIndexOf('!'), range = of.slice(cut + 1);
  if (cut < 0 || !range || !of.startsWith('sheets/')) return;
  waiting = { place: of.slice('sheets/'.length, cut), range, at: now };
  window.dispatchEvent(new CustomEvent(SHOW_CELLS));
}

/** What is asked for on this sheet ("Trip/Costs"), given once. */
export function takeCells(place: string, now = Date.now()): string | null {
  if (waiting && now - waiting.at > WAITS_MS) waiting = null;
  if (waiting?.place !== place) return null;
  const { range } = waiting;
  waiting = null;
  return range;
}

export function onCellsAsked(run: () => void): () => void {
  window.addEventListener(SHOW_CELLS, run);
  return () => window.removeEventListener(SHOW_CELLS, run);
}
