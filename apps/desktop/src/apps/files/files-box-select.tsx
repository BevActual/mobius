import { useCallback, useEffect, useRef, useState, type PointerEvent as ReactPointerEvent, type ReactNode, type RefObject } from 'react';
import { createPortal } from 'react-dom';

/** How far the pointer goes, with the button down, before a press becomes a box. */
const START_PX = 4;
/** This close to the top or bottom edge, the list scrolls while a box is drawn. */
const EDGE_PX = 28;

interface Box { left: number; top: number; right: number; bottom: number }
/** The rows a box touches, in the order they are shown. */
export function rowsIn(box: Box, rows: readonly { path: string; rect: Box }[]): string[] {
  return rows.filter(({ rect }) => rect.left < box.right && rect.right > box.left && rect.top < box.bottom && rect.bottom > box.top).map((r) => r.path);
}
/** The box between where the pointer went down and where it is now, whichever way it went. */
export const boxOf = (a: { x: number; y: number }, b: { x: number; y: number }): Box => ({ left: Math.min(a.x, b.x), top: Math.min(a.y, b.y), right: Math.max(a.x, b.x), bottom: Math.max(a.y, b.y) });

/** What a press is on: things with an action of their own, and an item's picture and name, which drag the item. */
const NOT_EMPTY = 'button, input, a, select, textarea, [role="dialog"], [role="menu"], .files-head, .files-crumbs, .files-column, .files-icon, .files-tile, .files-pic, .files-label, .files-tags, .files-rename';

/**
 * Drag a box over items to pick them, as in Explorer and Finder: from empty space, or from the empty part of a row that
 * is not picked yet (a picked row, or an item's own picture or name, drags the items). Ctrl or Shift adds to what is
 * picked. A press on empty space that goes nowhere picks nothing.
 */
export function useBoxSelect({ list, picked, onPick, onClear, onDone, off }: {
  list: RefObject<HTMLElement | null>;
  picked: ReadonlySet<string>;
  onPick: (paths: string[]) => void;
  onClear: () => void;
  /** The box was let go: the keyboard goes to what it picked. */
  onDone: () => void;
  off: boolean;
}): { onPointerDown: (e: ReactPointerEvent<HTMLElement>) => void; box: ReactNode } {
  const [box, setBox] = useState<Box | null>(null);
  const now = useRef({ picked, onPick, onClear, onDone, off });
  now.current = { picked, onPick, onClear, onDone, off };
  const stop = useRef<(() => void) | null>(null);
  useEffect(() => () => stop.current?.(), []);

  const onPointerDown = useCallback((e: ReactPointerEvent<HTMLElement>) => {
    const target = e.target as HTMLElement;
    const page = e.currentTarget;
    // Menus and panels are drawn elsewhere on the window though React has them inside this page.
    if (now.current.off || e.button !== 0 || e.pointerType === 'touch' || !page.contains(target) || target.closest(NOT_EMPTY)) return;
    const row = target.closest<HTMLElement>('[data-path]');
    if (row && (row.matches('.files-thing, .files-folder') || row.closest('[data-view="grid"]') || now.current.picked.has(row.dataset.path!))) return;
    let scroller: HTMLElement | null = page;
    while (scroller && !(scroller.scrollHeight > scroller.clientHeight + 1 && /auto|scroll/.test(getComputedStyle(scroller).overflowY))) scroller = scroller.parentElement;
    const scrolled = () => scroller?.scrollTop ?? 0;
    const adds = e.ctrlKey || e.metaKey || e.shiftKey;
    const kept = adds ? [...now.current.picked] : [];
    const from = { x: e.clientX, y: e.clientY + scrolled() };
    const at = { x: e.clientX, y: e.clientY };
    const draggable = row?.draggable ?? false;
    if (row) row.draggable = false; // This press draws a box; the row can be dragged again after it.
    const noText = (ev: Event) => ev.preventDefault();
    let drawing = false;
    let frame = 0;
    const draw = () => {
      const b = boxOf({ x: from.x, y: from.y - scrolled() }, at);
      setBox(b);
      const rows = [...(list.current?.querySelectorAll<HTMLElement>('[data-path]') ?? [])].map((el) => ({ path: el.dataset.path!, rect: el.getBoundingClientRect() }));
      now.current.onPick([...new Set([...kept, ...rowsIn(b, rows)])]);
    };
    const roll = () => {
      if (!scroller) return;
      const r = scroller.getBoundingClientRect();
      const by = at.y < r.top + EDGE_PX ? -12 : at.y > r.bottom - EDGE_PX ? 12 : 0;
      const before = scroller.scrollTop;
      if (by) scroller.scrollTop += by;
      if (scroller.scrollTop !== before) draw();
      frame = requestAnimationFrame(roll);
    };
    const move = (ev: PointerEvent) => {
      at.x = ev.clientX; at.y = ev.clientY;
      if (!drawing) {
        if (Math.hypot(at.x - from.x, at.y + scrolled() - from.y) < START_PX) return;
        drawing = true;
        frame = requestAnimationFrame(roll);
      }
      ev.preventDefault();
      draw();
    };
    const end = () => {
      stop.current = null;
      cancelAnimationFrame(frame);
      window.removeEventListener('selectstart', noText);
      window.removeEventListener('pointermove', move);
      window.removeEventListener('pointerup', up);
      window.removeEventListener('pointercancel', end);
      window.removeEventListener('keydown', key, true);
      if (row) row.draggable = draggable;
      setBox(null);
    };
    const up = () => {
      end();
      if (drawing) {
        // The click that ends a box is not a click on the row under it.
        const swallow = (ev: MouseEvent) => { ev.stopPropagation(); ev.preventDefault(); };
        window.addEventListener('click', swallow, { capture: true, once: true });
        window.setTimeout(() => window.removeEventListener('click', swallow, true), 0);
        now.current.onDone();
      } else if (!row && !adds) now.current.onClear();
    };
    const key = (ev: KeyboardEvent) => { if (ev.key === 'Escape' && drawing) { ev.preventDefault(); ev.stopPropagation(); now.current.onPick(kept); end(); } };
    window.addEventListener('selectstart', noText);
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', up);
    window.addEventListener('pointercancel', end);
    window.addEventListener('keydown', key, true);
    stop.current = end;
  }, [list]);

  return { onPointerDown, box: box && createPortal(<div className="files-box" aria-hidden="true" style={{ left: box.left, top: box.top, width: box.right - box.left, height: box.bottom - box.top }} />, document.body) };
}
