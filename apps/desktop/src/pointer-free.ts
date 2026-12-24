/**
 * Whether the pointer is let go. An app that drags (a sticky note, a wall, a clip) writes its file from what it held when
 * the drag began, so a change from elsewhere waits for the drag to end before it is put in.
 */
let down = false;
let dragging = false;
const waiting: Array<() => void> = [];
/** Longest wait: a press whose end was never told (the pointer left for another program) doesn't hold changes back. */
const MOST_MS = 15_000;

function free(): void {
  down = dragging = false;
  // The app's own answer to letting go (its last write) comes first.
  window.setTimeout(() => { if (!down) for (const go of waiting.splice(0)) go(); }, 0);
}
if (typeof window !== 'undefined') {
  window.addEventListener('pointerdown', () => { down = true; }, true);
  // A thing dragged by the system's own drag cancels the pointer as it starts.
  window.addEventListener('dragstart', () => { down = dragging = true; }, true);
  window.addEventListener('pointercancel', () => { if (!dragging) free(); }, true);
  for (const end of ['pointerup', 'dragend', 'drop']) window.addEventListener(end, free, true);
  window.addEventListener('blur', free);
}

/** Once no button is held. */
export function pointerFree(): Promise<void> {
  if (!down) return Promise.resolve();
  return new Promise((resolve) => {
    waiting.push(resolve);
    window.setTimeout(resolve, MOST_MS);
  });
}
