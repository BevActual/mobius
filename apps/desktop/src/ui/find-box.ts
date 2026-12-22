/**
 * Ctrl+F in an app that has no find of its own: the search box to type in. A box in the work itself (Money's
 * transactions, Cards' cards) comes before the one over the app's list; a box in a dialog is the dialog's own.
 */
export function findBox(within: ParentNode): HTMLInputElement | null {
  const boxes = [...within.querySelectorAll<HTMLInputElement>('input[type="search"]')]
    .filter((box) => !box.disabled && !box.closest('[role="dialog"], [inert]') && box.getClientRects().length > 0);
  return boxes.find((box) => box.closest('.ui-panels-content')) ?? boxes[0] ?? null;
}

/** Whether a key press asks to find: Ctrl+F, or Cmd+F on a Mac, with nothing else held. */
export const asksToFind = (e: Pick<KeyboardEvent, 'key' | 'ctrlKey' | 'metaKey' | 'altKey' | 'shiftKey'>): boolean =>
  (e.ctrlKey || e.metaKey) && !e.altKey && !e.shiftKey && e.key.toLowerCase() === 'f';

/**
 * Whether the app drawn in `node` is the one to answer: it is on screen, no dialog is open over it, and the keyboard is
 * not in another app beside it.
 */
export function answersFind(node: Element | null): node is Element {
  if (!node || node.getClientRects().length === 0 || document.querySelector('[role="dialog"][aria-modal="true"], .ui-dialog')) return false;
  const from = document.activeElement?.closest('.ui-panels');
  return !from || from.contains(node) || node.contains(from);
}

/** Runs `run` on a key while the app drawn in `node` is the one being worked in. It hears the key before the search box does. */
function onAppKey(asks: (e: KeyboardEvent) => boolean, node: () => Element | null, run: () => void): () => void {
  const onKey = (e: KeyboardEvent) => { if (!e.defaultPrevented && asks(e) && answersFind(node())) { e.preventDefault(); run(); } };
  document.addEventListener('keydown', onKey);
  return () => document.removeEventListener('keydown', onKey);
}
/** Ctrl+F opens the app's own find. */
export const onFindKey = (node: () => Element | null, find: () => void) => onAppKey(asksToFind, node, find);
/** Ctrl+P prints what the app has open. */
export const onPrintKey = (node: () => Element | null, print: () => void) =>
  onAppKey((e) => (e.ctrlKey || e.metaKey) && !e.altKey && !e.shiftKey && e.key.toLowerCase() === 'p', node, print);
/** Ctrl+N makes the app's new thing. */
export const onNewKey = (node: () => Element | null, make: () => void) =>
  onAppKey((e) => (e.ctrlKey || e.metaKey) && !e.altKey && !e.shiftKey && e.key.toLowerCase() === 'n', node, make);
