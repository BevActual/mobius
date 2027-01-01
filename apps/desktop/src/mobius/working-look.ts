import { useSyncExternalStore } from 'react';

/**
 * Polish pilot: how Mobius shows it is at work, while Andrew compares them: the dot matrix (today's), the living
 * trefoil, or the glow (a band of colour travelling round the edge of the app Mobius is working in, and a shimmer on
 * the line saying what it is doing). The View menu's two preview items flip it; it is kept on this computer only.
 */
export type WorkingLook = 'matrix' | 'trefoil' | 'glow';
const KEY = 'mobius.workingLook';
const EVENT = 'mobius-working-look';

export function workingLook(): WorkingLook {
  try { const v = localStorage.getItem(KEY); return v === 'trefoil' || v === 'glow' ? v : 'matrix'; } catch { return 'matrix'; }
}
export function setWorkingLook(look: WorkingLook): void {
  try { localStorage.setItem(KEY, look); } catch { /* kept for this window only */ }
  window.dispatchEvent(new Event(EVENT));
}
const subscribe = (on: () => void) => { window.addEventListener(EVENT, on); return () => window.removeEventListener(EVENT, on); };
export const useWorkingLook = (): WorkingLook => useSyncExternalStore(subscribe, workingLook, () => 'matrix');
