import { useEffect, useRef } from 'react';
import { onCommand } from './commands';

/** The views listening now, so a key pressed in one of them is not taken by another beside it. */
const views = new Set<string>();

/**
 * Undo and redo for an app with a history of its own: from the Edit menu, and from Ctrl+Z, Ctrl+Shift+Z and Ctrl+Y while
 * its view (a selector) shows. In a text field the keys stay the field's own.
 */
export function useUndoKeys(view: string, undo: () => void, redo: () => void) {
  const now = useRef({ undo, redo });
  now.current = { undo, redo };
  useEffect(() => {
    views.add(view);
    const offUndo = onCommand('undo', () => now.current.undo());
    const offRedo = onCommand('redo', () => now.current.redo());
    const onKey = (e: KeyboardEvent) => {
      const k = e.key.toLowerCase();
      if (e.defaultPrevented || !(e.ctrlKey || e.metaKey) || e.altKey || (k !== 'z' && k !== 'y')) return;
      const t = e.target instanceof HTMLElement ? e.target : null;
      if (t && (['INPUT', 'TEXTAREA', 'SELECT'].includes(t.tagName) || t.isContentEditable || t.closest('[role="dialog"]'))) return;
      if (t && [...views].some((v) => v !== view && t.closest(v))) return;
      const shows = [...document.querySelectorAll<HTMLElement>(view)].some((el) => el.getClientRects().length > 0);
      if (!shows) return;
      e.preventDefault();
      if (k === 'y' || e.shiftKey) now.current.redo(); else now.current.undo();
    };
    window.addEventListener('keydown', onKey);
    return () => { views.delete(view); offUndo(); offRedo(); window.removeEventListener('keydown', onKey); };
  }, [view]);
}
