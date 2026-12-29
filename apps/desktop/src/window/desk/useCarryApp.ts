import { useCallback, useEffect, useRef, useState, type PointerEvent as ReactPointerEvent } from 'react';
import type { AppId } from '../../apps';

/** An app's icon held and carried: `at` is the place in the row it would be let go at, null while it is not over the row. */
export interface Carried { app: AppId; x: number; y: number; at: number | null }

/** How near the row counts as over it. */
const NEAR = 28;

/**
 * An app's icon carried with the pointer: along the row to change its place, or down into it from All apps. The window
 * hears the pull, as an icon is small. A press that carried something is not also a click.
 */
export function useCarryApp(drop: (app: AppId, at: number) => void) {
  const row = useRef<HTMLDivElement>(null);
  const [carried, setCarried] = useState<Carried | null>(null);
  const did = useRef(false);
  const stop = useRef<(() => void) | null>(null);
  const dropNow = useRef(drop);
  dropNow.current = drop;
  useEffect(() => () => stop.current?.(), []);
  const hold = useCallback((app: AppId, e: ReactPointerEvent<HTMLElement>) => {
    if (e.button !== 0) return;
    stop.current?.();
    did.current = false;
    const from = { x: e.clientX, y: e.clientY };
    let last: Carried | null = null;
    const move = (ev: PointerEvent) => {
      if (!last && Math.hypot(ev.clientX - from.x, ev.clientY - from.y) < 7) return;
      did.current = true;
      const box = row.current?.getBoundingClientRect();
      const over = !!box && ev.clientY > box.top - NEAR && ev.clientY < box.bottom + NEAR && ev.clientX > box.left - NEAR && ev.clientX < box.right + NEAR;
      const at = over ? [...row.current!.querySelectorAll<HTMLElement>('[data-dock-app]')].filter((el) => { const r = el.getBoundingClientRect(); return ev.clientX > r.left + r.width / 2; }).length : null;
      last = { app, x: ev.clientX, y: ev.clientY, at };
      setCarried(last);
    };
    const end = (ev: PointerEvent) => {
      stop.current?.();
      if (last && last.at !== null && ev.type === 'pointerup') dropNow.current(app, last.at);
    };
    stop.current = () => {
      window.removeEventListener('pointermove', move); window.removeEventListener('pointerup', end); window.removeEventListener('pointercancel', end);
      stop.current = null;
      setCarried(null);
      // The click that ends a carry comes right after it.
      window.setTimeout(() => { did.current = false; }, 0);
    };
    window.addEventListener('pointermove', move); window.addEventListener('pointerup', end); window.addEventListener('pointercancel', end);
  }, []);
  return { row, carried, hold, /** Whether the click now heard only ended a carry. */ wasCarry: () => did.current };
}
