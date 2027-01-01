/** Fitting and zooming, and which frame of an animation is shown. */
import { useCallback, useRef, useEffect, useMemo } from 'react';
import { fitZoom, clampZoom } from '../paint-doc';
import { onionAlpha } from '../paint-animation';
import { runsOf, lengthOf, isMaster, layersAt, rowOf, onionOf } from '../paint-timeline';
import { usePlaying, useFrame } from '../paint-playhead';
import { type PaintLayer, composite } from '../usePaint';
import { tinted } from './layers';
import type { WithPaintState } from './usePaintState';

export function usePaintView(w: WithPaintState) {
  const {
    box, open, setView, view, paint, layer, flat,
  } = w;
  const fit = useCallback(() => {
    if (!box.w || !box.h) return;
    const z = fitZoom(open.width, open.height, box.w, box.h);
    const v = { zoom: z, x: (box.w - open.width * z) / 2, y: (box.h - open.height * z) / 2 };
    fitView.current = v;
    setView(v);
  }, [box.w, box.h, open.width, open.height]);
  // While the view is still as fitted (not zoomed or moved since), it fits again when the view's size changes: a
  // picture opened while Paint was out of sight (Edit in Paint from Photo) is fitted to the room it then gets.
  const fitView = useRef<typeof view | null>(null);
  useEffect(() => { if (box.w && view === fitView.current) fit(); }, [box.w, box.h]); // eslint-disable-line react-hooks/exhaustive-deps
  const fitted = useRef<string | null>(null);
  // Fitted again when another picture opens or this one changes size (crop, canvas size).
  const fitKey = `${open.name}:${open.width}x${open.height}`;
  useEffect(() => { if (box.w && fitted.current !== fitKey) { fitted.current = fitKey; fit(); } }, [box.w, fitKey, fit]);
  /** Zooms to `z`, keeping the picture's point under (`sx`, `sy`) of the view where it is. */
  const zoomTo = useCallback((z: number, sx = box.w / 2, sy = box.h / 2) => {
    setView((v) => { const nz = clampZoom(z); const px = (sx - v.x) / v.zoom, py = (sy - v.y) / v.zoom; return { zoom: nz, x: sx - px * nz, y: sy - py * nz }; });
  }, [box.w, box.h]);

  // Animation (paint-timeline.ts): the drawings on the frame showing, with the ones either side of it in the same row
  // faint behind (onion skin). While it plays, a drawing held for several frames is drawn once.
  const anim = open.animation ?? null;
  const playing = usePlaying(paint.playhead);
  const starts = useMemo(() => (anim && playing ? runsOf(paint.layers, lengthOf(paint.layers, anim.length)).map((r) => r.at) : []), [anim, playing, paint.layers]);
  const frameNow = useFrame(paint.playhead, (f) => (starts.length ? starts.reduce((was, at) => (at <= f ? at : was), 1) : f));
  // A mouth being drawn shows on the frame in place of its row's own, over another one, faint.
  const posing = !playing && layer?.pose && !layer.cel ? layer : null;
  const onionOn = !!anim && !playing && (!!layer?.cel || !!posing) && anim.before + anim.after > 0;
  const viewLayers = useMemo(() => {
    if (!anim) return paint.layers.filter((l) => !isMaster(l));
    const now = layersAt(paint.layers, frameNow, posing?.id);
    if (!onionOn || !layer) return now;
    if (posing) {
      const others = paint.layers.filter((l) => isMaster(l) && l !== posing && rowOf(l) === rowOf(posing) && paint.isDrawn(l.canvas));
      const other = others.find((l) => l.pose === 'rest') ?? others[others.length - 1];
      const at = now.indexOf(posing);
      return other ? [...now.slice(0, at + 1), { ...other, canvas: tinted(other.canvas, -1, paint.stampOf(other.canvas)), opacity: onionAlpha(1), clip: false }, ...now.slice(at + 1)] : now;
    }
    const row = rowOf(layer);
    const ghosts = onionOf(paint.layers, row, frameNow, anim.before, anim.after).sort((a, b) => a.away - b.away)
      .map(({ layer: l, side, away }): PaintLayer => ({ ...l, canvas: tinted(l.canvas, side, paint.stampOf(l.canvas)), opacity: l.opacity * onionAlpha(away), blend: 'source-over', style: null, adjust: null, clip: false }));
    // Under the row's own drawing, and under what that is clipped to.
    let at = now.findIndex((l) => l.cel && rowOf(l) === row);
    while (now[at]?.clip) at += 1;
    return [...now.slice(0, at + 1), ...ghosts, ...now.slice(at + 1)];
  }, [anim, frameNow, onionOn, layer, paint.layers, paint.version]); // eslint-disable-line react-hooks/exhaustive-deps
  /** The picture without onion skin, for what reads its colors: only what is really on this frame counts. */
  const asKept = () => (onionOn ? composite(layersAt(paint.layers, frameNow, posing?.id), open.width, open.height, undefined, undefined, paint.version) : flat.current);
  const toggleAnimation = () => { if (anim) paint.stopAnimation(); else paint.startAnimation(); };
  return {
    fit, zoomTo, anim, playing, frameNow, viewLayers, asKept, toggleAnimation,
  };
}

export type WithPaintView = WithPaintState & ReturnType<typeof usePaintView>;
