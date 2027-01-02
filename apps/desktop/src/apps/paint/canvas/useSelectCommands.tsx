/** What the menus and keys do with a selection. */
import { useRef, useEffect } from 'react';
import { withRecent } from '../paint-doc';
import { selectAll, clipTo } from '../paint-select';
import { drawingsOf, rowOf } from '../paint-timeline';
import { blankCanvas } from '../usePaint';
import { shiftByHalf } from '../paint-repeat';
import type { WithFillAndFilters } from './useFillAndFilters';

export function useSelectCommands(w: WithFillAndFilters) {
  const {
    open, paint, selRef, select, layer, lastSel, usable, commitOver, boxArea, onMask, brush, setBrush, whole, lift,
    commitLift, beginLift, reshape, cancelLift, frameNow, tool, commitTyping,
  } = w;
  // The Select menu's commands, and the pixels in the selection.
  const W = open.width, H = open.height;
  const selectCmd = {
    // Adjustment layers (with a mask from the selection, when there is one) and clipping.
    adjust: () => { if (paint.addAdjustLayer(selRef.current?.mask)) select(null); },
    clip: () => { if (layer && paint.layers.indexOf(layer) < paint.layers.length - 1) paint.setLayer(layer.id, { clip: !layer.clip }); },
    group: () => { if (layer && !layer.group) paint.groupLayer(layer.id); },
    /** The marked drawing's row, in playing order. */
    row: () => (layer?.cel ? drawingsOf(paint.layers, rowOf(layer)) : null),
    all: () => select(selectAll(W, H)),
    none: () => select(null),
    again: () => { if (lastSel.current) select(lastSel.current); },
    invert: () => select(selectAll(W, H, selRef.current)),
    clear: () => {
      const s = selRef.current;
      if (!s || !usable(layer)) return;
      // On a mask, clearing hides the layer there.
      commitOver(layer, s.mask, 1, true, boxArea(s.bounds), 'Clear', onMask);
    },
    fill: () => {
      const on = paint.layerToPaint();
      if (!usable(on)) return;
      const onMask = !!(on.mask && (paint.editMask || on.adjust));
      const s = selRef.current;
      const c = blankCanvas(W, H);
      const cg = c.getContext('2d')!;
      cg.fillStyle = onMask ? '#000000' : brush.color; cg.fillRect(0, 0, W, H);
      if (s) clipTo(cg, s);
      // On a mask, filling shows the layer there.
      if (!onMask) setBrush({ recent: withRecent(brush.recent, brush.color) });
      commitOver(on, c, 1, false, s ? boxArea(s.bounds) : whole(), 'Fill', onMask);
    },
    copyToLayer: () => {
      if (!layer) return;
      const s = selRef.current;
      const c = blankCanvas(W, H);
      const cg = c.getContext('2d')!;
      cg.drawImage(layer.canvas, 0, 0);
      if (s) clipTo(cg, s);
      paint.addLayerFrom(c, `${layer.name} copy`, s ? 'Layer via copy' : 'Duplicate layer');
    },
    transform: () => { if (lift.current) commitLift(); else beginLift('Transform'); },
    flipH: () => reshape('Flip', (t) => ({ ...t, sx: -t.sx })),
    flipV: () => reshape('Flip', (t) => ({ ...t, sy: -t.sy })),
    turn: (by: 1 | -1) => reshape('Rotate', (t) => ({ ...t, angle: t.angle + (by * Math.PI) / 2 })),
    crop: () => {
      const s = selRef.current;
      if (!s) return;
      if (lift.current) commitLift();
      const b = s.bounds;
      paint.resizePicture('Crop', b.w, b.h, (g, from) => g.drawImage(from, -b.x, -b.y), (t) => ({ ...t, x: t.x - b.x, y: t.y - b.y }));
    },
    half: () => {
      if (lift.current) commitLift();
      paint.resizePicture('Shift by half', W, H, (g, from) => shiftByHalf(g, from, { w: W, h: H }));
    },
    nudge: (dx: number, dy: number) => {
      if (layer?.text && !selRef.current && !lift.current) { paint.setTextLayer(layer.id, { ...layer.text, x: layer.text.x + dx, y: layer.text.y + dy }, 'Move text'); return; }
      reshape('Move', (t) => ({ ...t, x: t.x + dx, y: t.y + dy }));
    },
  };
  const cmd = useRef(selectCmd);
  cmd.current = selectCmd;
  const liftRef = useRef({ commitLift, cancelLift });
  liftRef.current = { commitLift, cancelLift };
  // Changing layer or tool puts down what was being moved.
  useEffect(() => { liftRef.current.commitLift(); }, [paint.current, frameNow]);
  useEffect(() => { if (tool !== 'move') liftRef.current.commitLift(); }, [tool]);
  // Leaving the Text tool, or the picture, keeps what was typed.
  const typingDone = useRef(commitTyping);
  typingDone.current = commitTyping;
  useEffect(() => { if (tool !== 'text') typingDone.current(); }, [tool]);
  useEffect(() => () => typingDone.current(), []);
  return {
    selectCmd, cmd, liftRef,
  };
}

export type WithSelectCommands = WithFillAndFilters & ReturnType<typeof useSelectCommands>;
