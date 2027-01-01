/**
 * The window's view state (open tabs, layout, pane widths, hidden calendars) lives in the web view's own storage, which
 * belongs to one web engine: moving the interface to another starts with it empty. So a copy is kept in the profile's
 * data folder (`uiState`), refreshed as it changes, and brought back when this engine's storage has none or another
 * engine wrote the copy last. On Windows that is someone who used WebView2 up to 0.1.44, which could still be chosen.
 */

/** The key in the copy saying which engine wrote it. Not a view state key: it never goes into storage. */
export const WRITTEN_BY = '__engine';

/** Which web engine this window runs in: WebView2 (0.1.44 and before) says Edg/ in its user agent;
 * Mobius's Chromium does not. */
export function engineOf(userAgent: string): string {
  return userAgent.includes(' Edg/') ? 'webview2' : userAgent.includes(' Chrome/') ? 'chromium' : 'webkit';
}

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

/**
 * Puts the copy in place of this storage's own Mobius keys, when the copy was written by another engine (it ran
 * after this storage was last used, so it is newer). Says whether it did.
 */
export function restoreFromOtherEngine(storage: Storage, saved: Record<string, string> | null, engine: string): boolean {
  const by = saved?.[WRITTEN_BY];
  if (!saved || !by || by === engine) return false;
  const mine = Object.keys(snapshot(storage));
  if (mine.length === 0) return restoreIfEmpty(storage, saved);
  for (const key of mine) storage.removeItem(key);
  return restoreIfEmpty(storage, saved);
}

/** Before anything reads view state: bring the saved copy back if this engine starts empty or the other wrote last. */
export async function carryOverViewState(waitMs = 800): Promise<void> {
  const bridge = window.mobius?.uiState;
  if (!bridge) return;
  try {
    const saved = await Promise.race([bridge.load(), new Promise<null>((resolve) => setTimeout(() => resolve(null), waitMs))]);
    const engine = engineOf(navigator.userAgent);
    if (restoreFromOtherEngine(window.localStorage, saved, engine) || restoreIfEmpty(window.localStorage, saved)) console.log('[mobius] view state carried over from the saved copy');
  } catch { /* No copy, or no storage: the window opens as new. */ }
}

/** The copy last written, so an unchanged state is not written again, and that write while it is in flight. */
let lastSaved = '';
let writing: Promise<void> = Promise.resolve();

/**
 * Writes the copy now if the view state changed since the last write, and resolves once it is on disk (or the write
 * failed). Quitting waits for this, so the last tabs opened are in the copy.
 */
export async function saveViewStateNow(): Promise<void> {
  const bridge = window.mobius?.uiState;
  if (!bridge) return;
  let state: Record<string, string>;
  try { state = snapshot(window.localStorage); } catch { return; /* No storage to copy. */ }
  state[WRITTEN_BY] = engineOf(navigator.userAgent);
  const text = JSON.stringify(state);
  // Unchanged: wait for the write of this same state if it is still going, so quitting never outruns it.
  if (text === lastSaved) return writing;
  lastSaved = text;
  writing = bridge.save(state).catch(() => { lastSaved = ''; });
  return writing;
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
  // Quitting itself awaits saveViewStateNow beside the documents' saves (window/useMobiusState.tsx), so Mobius waits for it.
  return () => {
    window.clearInterval(timer);
    document.removeEventListener('visibilitychange', onHide);
    window.removeEventListener('pagehide', save);
  };
}
