import { useSyncExternalStore } from 'react';

const RAIL_KEY = 'mobius.messages.rail';
const readRail = (): string => { try { return localStorage.getItem(RAIL_KEY) ?? 'all'; } catch { return 'all'; } };
// Which conversations show, shared by the list and the middle panel (which shows the space while it is set up).
let railNow = readRail();
const railListeners = new Set<() => void>();
export function setRailChoice(id: string) {
  railNow = id;
  try { localStorage.setItem(RAIL_KEY, id); } catch { /* kept for this session only */ }
  railListeners.forEach((l) => l());
}
/** Which conversations show: 'all', 'space', an account's id, or on the Desk also 'unread', 'rooms' or 'people'. */
export const useRailChoice = (): string => useSyncExternalStore((l) => { railListeners.add(l); return () => { railListeners.delete(l); }; }, () => railNow);
