import { useEffect, useRef } from 'react';
import type { Editor } from '@tiptap/react';
import { keepView, notePlace, type DocPlace } from './doc-places';
import { keepStop, stopIn, type Stop } from './where-stopped';

const REST_MS = 400;

/** Runs `write` once `place` in `thing` has rested, and when the thing is left: for a place kept over a restart. */
export function useAtRest(thing: string | null, place: string, write: () => void): void {
  const last = useRef(write);
  // After the render, so that leaving still writes for what was left.
  useEffect(() => { last.current = write; });
  useEffect(() => { if (!thing) return undefined; const t = window.setTimeout(() => last.current(), REST_MS); return () => window.clearTimeout(t); }, [thing, place]);
  useEffect(() => (thing ? () => last.current() : undefined), [thing]);
}

/**
 * Keeps where you are in a page as you move and write, so it opens there again, after a restart too (doc-places.ts), and
 * its card on the Desk says it (where-stopped.ts). `kind` is the page's folder ("docs"); `here` says whether the page in
 * the editor is this one. `quiet` keeps its words out of both: a locked note.
 */
export function useKeptPlace({ editor, scroller, kind, path, here, quiet = false }: { editor: Editor | null; scroller: HTMLElement | null; kind: 'docs' | 'notes'; path: string | null; here: () => boolean; quiet?: boolean }): void {
  const now = useRef(here);
  now.current = here;
  useEffect(() => {
    if (quiet && path) keepStop(`${kind}/${path}`, null);
    if (!scroller || !editor || !path) return undefined;
    let place: DocPlace | null = null, stop: Stop | null = null, timer = 0;
    const write = () => {
      window.clearTimeout(timer);
      if (!place) return;
      if (!quiet) { keepView(`${kind}:${path}`, place); keepStop(`${kind}/${path}`, stop); }
      place = null;
    };
    const keep = (writing: boolean) => {
      if (editor.isDestroyed || !now.current()) return;
      const { from, to } = editor.state.selection;
      place = { top: scroller.scrollTop, from, to };
      notePlace(`${kind}:${path}`, place);
      // Where the cursor is, unless the page was read on past it: then the part in view.
      const box = scroller.getBoundingClientRect();
      let seen = true;
      if (!writing) { try { const c = editor.view.coordsAtPos(from); seen = c.bottom > box.top && c.top < box.bottom; } catch { seen = true; } }
      const at = seen ? from : editor.view.posAtCoords({ left: box.left + box.width / 2, top: box.top + Math.min(160, box.height / 3) })?.pos ?? from;
      stop = stopIn(editor.state.doc, at, seen);
      window.clearTimeout(timer);
      timer = window.setTimeout(write, REST_MS);
    };
    const moved = () => keep(true), scrolled = () => keep(false);
    scroller.addEventListener('scroll', scrolled, { passive: true });
    editor.on('selectionUpdate', moved);
    window.addEventListener('pagehide', write);
    return () => { write(); scroller.removeEventListener('scroll', scrolled); editor.off('selectionUpdate', moved); window.removeEventListener('pagehide', write); };
  }, [editor, scroller, kind, path, quiet]);
}
