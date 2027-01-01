/** Opening a board at one thing on it: a task made from a note leads back to that note. */
const SHOW_ITEM = 'mobius:board-item';
let waiting: { path: string; item: string } | null = null;

/** Asks for `item` on the board at `path`. The board takes it once it is open, or at once when it already is. */
export function landOnItem(path: string, item: string): void {
  waiting = { path, item };
  window.dispatchEvent(new CustomEvent(SHOW_ITEM));
}

/** What is asked for on this board, given once. One asked for on another board goes on waiting for it. */
export function takeLanding(path: string): string | null {
  const asked = waiting;
  if (!asked || asked.path !== path) return null;
  waiting = null;
  return asked.item;
}

export function onLanding(run: () => void): () => void {
  window.addEventListener(SHOW_ITEM, run);
  return () => window.removeEventListener(SHOW_ITEM, run);
}
