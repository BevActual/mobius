/** The keys and the wheel. */
import { useCallback, useEffect } from 'react';
import { zoomStep, BRUSH_SIZES } from '../paint-doc';
import { covers } from '../paint-timeline';
import { onCommand } from '../../../common/basics/commands';
import { inField, TOOLS } from './parts';
import type { WithSelectCommands } from './useSelectCommands';

export function usePaintKeys(w: WithSelectCommands) {
  const {
    lift, liftRef, paint, toPicture, zoomTo, viewRef, unturn, setView, screen, setSpace, setAlt, cmd, draft, selRef,
    tool, fit, holdRef, turnView, setBrush, brush, redraw,
  } = w;
  // Undo while transforming lets go of the transform first.
  const undo = useCallback(() => { if (lift.current) { liftRef.current.cancelLift(); return; } paint.undo(); }, [paint]);
  useEffect(() => {
    const stopUndo = onCommand('undo', undo);
    return () => stopUndo();
  }, [undo]);

  const onWheel = useCallback((e: WheelEvent) => {
    e.preventDefault();
    if (e.ctrlKey || e.metaKey) { const p = toPicture(e); zoomTo(viewRef.current.zoom * Math.exp(-e.deltaY * 0.0025), p.sx, p.sy); return; }
    const [dx, dy] = unturn(e.shiftKey ? e.deltaY : e.deltaX, e.shiftKey ? 0 : e.deltaY);
    setView((v) => ({ ...v, x: v.x - dx, y: v.y - dy }));
  }, [zoomTo]);
  useEffect(() => {
    const c = screen.current;
    c?.addEventListener('wheel', onWheel, { passive: false });
    return () => c?.removeEventListener('wheel', onWheel);
  }, [onWheel]);

  // Keys: tools, size, zoom, undo.
  useEffect(() => {
    const down = (e: KeyboardEvent) => {
      if (inField(e.target) || document.querySelector('.ui-dialog')) return;
      const mod = e.ctrlKey || e.metaKey;
      const k = e.key.toLowerCase();
      if (e.key === ' ' && !mod) { e.preventDefault(); setSpace(true); return; }
      if (e.key === 'Alt') { setAlt(true); return; }
      if (mod && k === 'z') { e.preventDefault(); if (e.shiftKey) paint.redo(); else undo(); return; }
      const c = cmd.current;
      // Selections and transforms, with Photoshop's keys.
      if (mod && !e.shiftKey && k === 'a') { e.preventDefault(); c.all(); return; }
      if (mod && !e.shiftKey && k === 'd') { e.preventDefault(); c.none(); return; }
      if (mod && e.shiftKey && k === 'd') { e.preventDefault(); c.again(); return; }
      if (mod && e.shiftKey && k === 'i') { e.preventDefault(); c.invert(); return; }
      if (mod && !e.shiftKey && k === 'j') { e.preventDefault(); c.copyToLayer(); return; }
      if (mod && !e.shiftKey && k === 's' && paint.open?.source) { e.preventDefault(); void paint.saveBack(); return; }
      if (mod && e.altKey && !e.shiftKey && k === 'g') { e.preventDefault(); c.clip(); return; }
      if (mod && !e.altKey && !e.shiftKey && k === 'g') { e.preventDefault(); c.group(); return; }
      if (mod && !e.shiftKey && k === 't') { e.preventDefault(); c.transform(); return; }
      if (lift.current && e.key === 'Enter') { e.preventDefault(); liftRef.current.commitLift(); return; }
      if (e.key === 'Escape' && paint.between && !lift.current && !draft.current) { e.preventDefault(); paint.discardBetween(); return; }
      if (e.key === 'Escape' && (lift.current || draft.current)) { e.preventDefault(); draft.current = null; liftRef.current.cancelLift(); return; }
      if (e.altKey && !mod && e.key === 'Backspace') { e.preventDefault(); c.fill(); return; }
      if (!mod && !e.altKey && (e.key === 'Delete' || e.key === 'Backspace') && selRef.current && !lift.current) { e.preventDefault(); c.clear(); return; }
      const arrow = ({ ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] } as Record<string, [number, number]>)[e.key];
      if (arrow && !mod && (lift.current || tool === 'move')) {
        e.preventDefault();
        const by = e.shiftKey ? 10 : 1;
        c.nudge(arrow[0] * by, arrow[1] * by);
        return;
      }
      if (mod && k === 'y') { e.preventDefault(); paint.redo(); return; }
      if (mod && e.shiftKey && k === 'n') { e.preventDefault(); paint.addLayer(); return; }
      if (mod && (k === '0')) { e.preventDefault(); fit(); return; }
      if (mod && (k === '1')) { e.preventDefault(); zoomTo(1); return; }
      if (mod && (k === '=' || k === '+')) { e.preventDefault(); zoomTo(zoomStep(viewRef.current.zoom, 1)); return; }
      if (mod && k === '-') { e.preventDefault(); zoomTo(zoomStep(viewRef.current.zoom, -1)); return; }
      if (mod || e.altKey) return;
      if (paint.open?.animation) {
        // The animation's keys: comma and full stop step a frame (with Shift, a drawing), Enter plays, N draws a new one.
        const row = c.row();
        if (e.key === ',' || e.key === '.') { e.preventDefault(); paint.play(false); paint.goTo(paint.playhead.frame + (e.key === '.' ? 1 : -1)); return; }
        if ((e.key === '<' || e.key === '>') && row) {
          e.preventDefault();
          const f = paint.playhead.frame;
          const to = e.key === '>' ? row.find((l) => l.cel.at > f) : row.filter((l) => l.cel.at < f && !covers(l.cel, f)).pop();
          if (to) { paint.play(false); paint.goTo(to.cel.at); }
          return;
        }
        // On a button, Enter presses it.
        if (e.key === 'Enter' && !(e.target as Element).closest?.('button, a, [role="option"]')) { e.preventDefault(); paint.play(!paint.playhead.playing); return; }
        if (k === 'n') { e.preventDefault(); if (e.shiftKey) paint.startBetween(); else paint.addDrawing(); return; }
      }
      const t = TOOLS.find((x) => x.key.toLowerCase() === k);
      if (t) { e.preventDefault(); holdRef.current(t.id); return; }
      // Turning the canvas on screen, with Krita's keys: 4 and 6 by 15°, 5 straight again.
      if (k === '4' || k === '6') { e.preventDefault(); turnView(k === '4' ? -15 : 15); return; }
      if (k === '5') { e.preventDefault(); turnView(null); return; }
      if (k === '[' || k === ']') {
        e.preventDefault();
        const step = (v: number) => Math.round(Math.min(BRUSH_SIZES.max, Math.max(BRUSH_SIZES.min, k === ']' ? v * 1.2 + 1 : v / 1.2 - 1)));
        if (tool === 'eraser') setBrush({ eraserSize: step(brush.eraserSize) }); else setBrush({ size: step(brush.size) });
        redraw();
      }
    };
    const up = (e: KeyboardEvent) => { if (e.key === ' ') setSpace(false); if (e.key === 'Alt') setAlt(false); };
    const blur = () => { setSpace(false); setAlt(false); };
    window.addEventListener('keydown', down);
    window.addEventListener('keyup', up);
    window.addEventListener('blur', blur);
    return () => { window.removeEventListener('keydown', down); window.removeEventListener('keyup', up); window.removeEventListener('blur', blur); };
  }, [paint, fit, zoomTo, tool, brush, setBrush, redraw, undo]);
  return {

  };
}

export type WithPaintKeys = WithSelectCommands & ReturnType<typeof usePaintKeys>;
