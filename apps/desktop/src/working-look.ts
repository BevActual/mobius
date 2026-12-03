import { useSyncExternalStore } from 'react';

/**
 * Polish pilot: which picture shows Mobius at work, the dot matrix (today's) or the living trefoil, while Andrew
 * compares them. View › Living trefoil (preview) flips it; it is kept on this computer only.
 */
export type WorkingLook = 'matrix' | 'trefoil';
const KEY = 'mobius.workingLook';
const EVENT = 'mobius-working-look';

export function workingLook(): WorkingLook {
  try { return localStorage.getItem(KEY) === 'trefoil' ? 'trefoil' : 'matrix'; } catch { return 'matrix'; }
}
export function setWorkingLook(look: WorkingLook): void {
  try { localStorage.setItem(KEY, look); } catch { /* kept for this window only */ }
  window.dispatchEvent(new Event(EVENT));
}
const subscribe = (on: () => void) => { window.addEventListener(EVENT, on); return () => window.removeEventListener(EVENT, on); };
export const useWorkingLook = (): WorkingLook => useSyncExternalStore(subscribe, workingLook, () => 'matrix');
