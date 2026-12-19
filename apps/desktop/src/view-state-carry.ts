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

/** Keeps the saved copy current from now on (the main window only: every window shares one storage). */
export function keepViewStateCopy(): () => void {
  const bridge = window.mobius?.uiState;
  if (!bridge) return () => {};
  let last = '';
  const save = () => {
    try {
      const state = snapshot(window.localStorage);
      const text = JSON.stringify(state);
      if (text === last) return;
      last = text;
      void bridge.save(state).catch(() => { last = ''; });
    } catch { /* No storage to copy. */ }
  };
  const onHide = () => { if (document.visibilityState === 'hidden') save(); };
  save();
  const timer = window.setInterval(save, EVERY_MS);
  document.addEventListener('visibilitychange', onHide);
  window.addEventListener('pagehide', save);
  const stopQuit = window.mobius.tray?.onQuitting?.(save);
  return () => {
    window.clearInterval(timer);
    document.removeEventListener('visibilitychange', onHide);
    window.removeEventListener('pagehide', save);
    stopQuit?.();
  };
}
