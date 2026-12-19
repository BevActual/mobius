/**
 * The window's view state (open tabs, layout, pane widths, hidden calendars) lives in the web view's own storage, which
 * belongs to one web engine: moving the interface from WebView2 to Chromium starts with it empty. So a copy is kept in
 * the profile's data folder (`uiState`), refreshed as it changes, and brought back when this engine's storage has none.
 */

/** Mobius's own keys: the view state in place (`mobius.`) and other profiles' filed away (`mobius@`, viewState.ts). */
const OURS = /^mobius[.@]/;
/** How often a changed copy is written while the window is open; hiding the window and quitting write it at once. */
const EVERY_MS = 30_000;

export function snapshot(storage: Storage): Record<string, string> {
  const state: Record<string, string> = {};
  for (let i = 0; i < storage.length; i++) {
    const key = storage.key(i);
    if (key && OURS.test(key)) state[key] = storage.getItem(key) ?? '';
  }
  return state;
}

/** Puts a saved copy in place when this storage has none of Mobius's keys; says whether it did. */
export function restoreIfEmpty(storage: Storage, saved: Record<string, string> | null): boolean {
  if (!saved || Object.keys(snapshot(storage)).length > 0) return false;
  let put = false;
  for (const [key, value] of Object.entries(saved)) {
    if (!OURS.test(key) || typeof value !== 'string') continue;
    try { storage.setItem(key, value); put = true; } catch { return put; }
  }
  return put;
}

/** Before anything reads view state: bring the saved copy back if this engine starts empty. */
export async function carryOverViewState(waitMs = 800): Promise<void> {
  const bridge = window.mobius?.uiState;
  if (!bridge) return;
  try {
    const saved = await Promise.race([bridge.load(), new Promise<null>((resolve) => setTimeout(() => resolve(null), waitMs))]);
    if (restoreIfEmpty(window.localStorage, saved)) console.log('[mobius] view state carried over from the saved copy');
  } catch { /* No copy, or no storage: the window opens as new. */ }
}

/** The copy last written, so an unchanged state is not written again. */
let lastSaved = '';

/**
 * Writes the copy now if the view state changed since the last write, and resolves once it is on disk (or the write
 * failed). Quitting waits for this, so the last tabs opened are in the copy.
 */
export async function saveViewStateNow(): Promise<void> {
  const bridge = window.mobius?.uiState;
  if (!bridge) return;
  let state: Record<string, string>;
  try { state = snapshot(window.localStorage); } catch { return; /* No storage to copy. */ }
  const text = JSON.stringify(state);
  if (text === lastSaved) return;
  lastSaved = text;
  try { await bridge.save(state); } catch { lastSaved = ''; }
}

/** Keeps the saved copy current from now on (the main window only: every window shares one storage). */
export function keepViewStateCopy(): () => void {
  if (!window.mobius?.uiState) return () => {};
  const save = () => void saveViewStateNow();
  const onHide = () => { if (document.visibilityState === 'hidden') save(); };
  save();
  const timer = window.setInterval(save, EVERY_MS);
  document.addEventListener('visibilitychange', onHide);
  window.addEventListener('pagehide', save);
  // Quitting itself awaits saveViewStateNow beside the documents' saves (App.tsx), so Mobius waits for it.
  return () => {
    window.clearInterval(timer);
    document.removeEventListener('visibilitychange', onHide);
    window.removeEventListener('pagehide', save);
  };
}
