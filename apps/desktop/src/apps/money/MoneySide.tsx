import { useSyncExternalStore, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { AppSidebar } from '../../ui';

/**
 * Finance's list at the left, with the Desk on (docs/design/apps-and-the-desk.md): the open book's accounts and the other
 * views, drawn by the book itself, which has them; the frame gives the place. The books are under them once there is more
 * than one.
 */
let place: HTMLElement | null = null;
const heard = new Set<() => void>();
const given = (el: HTMLElement | null) => { if (el === place) return; place = el; for (const tell of heard) tell(); };
const watch = (tell: () => void) => { heard.add(tell); return () => { heard.delete(tell); }; };

export function MoneySide({ children }: { children?: ReactNode }) {
  return <><AppSidebar label="Accounts"><div ref={given} className="money-side" /></AppSidebar>{children}</>;
}

/** Draws the open book's part in that place, while it is there. */
export function InMoneySide({ children }: { children: ReactNode }) {
  const at = useSyncExternalStore(watch, () => place, () => null);
  return at && createPortal(children, at);
}

/** Whether the accounts stand at the left, so the page needs no row of them. */
export const useMoneySide = (): boolean => useSyncExternalStore(watch, () => place !== null && place.closest('[data-stands]') !== null, () => false);
