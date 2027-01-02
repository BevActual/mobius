/** Lifting what is selected to move, scale or turn it, and selecting by shape or color. */
import { clipRect, hexToRgb, withRecent } from '../paint-doc';
import { moved, traceOf, simplify } from '../paint-marks';
import { alphaBounds, placementOf, type Placement, isUnmoved, placedBounds, applyPlacement, placedAt, selectionOf, cornersOf, insidePolygon, combine, shapeMask, type SelectMode, maskFrom, floodMask, clipTo } from '../paint-select';
import { paintShape } from '../paint-shape';
import { bucketMask } from '../paint-bucket';
import { blankCanvas } from '../usePaint';
import { type Lift, HANDLES, along, HANDLE_CURSOR } from './parts';
import type { WithStrokes } from './strokes';

export function movingPieces(w: WithStrokes) {
  const {
    lift, usable, layer, open, selRef, paint, setLifting, redraw, grab, setSelState, viewRef, draft, select, reference,
    tolerance, contiguous, onMask, bucketAll, asKept, bucketGap, brush, setBrush, commitOver, grad, repeats, size, mark,
  } = w;
  // Moving and transforming: the pixels are lifted off the layer, placed, then put down as one step.
  const beginLift = (label: string): Lift | null => {
    if (lift.current) return lift.current;
    if (!usable(layer)) return null;
    const W = open.width, H = open.height;
    const s = selRef.current;
    const src = s ? s.bounds : alphaBounds(layer.canvas.getContext('2d')!.getImageData(0, 0, W, H).data, W, H);
    if (!src) { paint.setMessage(`${layer.name} has nothing on it to move.`); return null; }
    const content = blankCanvas(src.w, src.h);
    const cg = content.getContext('2d')!;
    cg.drawImage(layer.canvas, -src.x, -src.y);
    let mask: HTMLCanvasElement | null = null;
    if (s) {
      cg.globalCompositeOperation = 'destination-in'; cg.drawImage(s.mask, -src.x, -src.y);
      mask = blankCanvas(src.w, src.h); mask.getContext('2d')!.drawImage(s.mask, -src.x, -src.y);
    }
    const base = blankCanvas(W, H);
    const bg = base.getContext('2d')!;
    bg.drawImage(layer.canvas, 0, 0);
    bg.globalCompositeOperation = 'destination-out';
    if (s) bg.drawImage(s.mask, 0, 0); else bg.fillRect(src.x, src.y, src.w, src.h);
    const L: Lift = { layer, base, content, mask, src, t: placementOf(src), label };
    lift.current = L;
    setLifting(L.t);
    return L;
  };
  const place = (t: Placement) => { const L = lift.current; if (!L) return; L.t = t; setLifting(t); redraw(); };
  const cancelLift = () => { lift.current = null; grab.current = null; setLifting(null); redraw(); };
  const commitLift = () => {
    const L = lift.current;
    if (!L) return;
    lift.current = null; grab.current = null; setLifting(null);
    if (isUnmoved(L.t, L.src)) { redraw(); return; }
    const pb = placedBounds(L.t, L.src.w, L.src.h);
    const r = clipRect({ x0: Math.min(L.src.x, pb.x), y0: Math.min(L.src.y, pb.y), x1: Math.max(L.src.x + L.src.w, pb.x + pb.w), y1: Math.max(L.src.y + L.src.h, pb.y + pb.h) }, open.width, open.height);
    if (r) {
      const g = L.layer.canvas.getContext('2d')!;
      const before = g.getImageData(r.x, r.y, r.w, r.h);
      g.save();
      g.clearRect(r.x, r.y, r.w, r.h);
      g.beginPath(); g.rect(r.x, r.y, r.w, r.h); g.clip();
      g.drawImage(L.base, 0, 0);
      applyPlacement(g, L.t, L.src.w, L.src.h);
      g.imageSmoothingQuality = 'high';
      g.drawImage(L.content, 0, 0);
      g.restore();
      paint.recordPixels(L.layer, r.x, r.y, before, g.getImageData(r.x, r.y, r.w, r.h), L.label, L.layer.canvas,
        // Moved, sized or turned whole, its lines went the same way.
        L.mask ? undefined : (was) => was.map((m) => moved(m, ([x, y]) => placedAt(L.t, L.src, x, y), Math.sqrt(Math.abs(L.t.sx * L.t.sy)))));
    }
    // The selection goes where its pixels went.
    if (L.mask) {
      const m = blankCanvas(open.width, open.height);
      const mg = m.getContext('2d')!;
      applyPlacement(mg, L.t, L.src.w, L.src.h);
      mg.drawImage(L.mask, 0, 0);
      selRef.current = selectionOf(m);
      setSelState(selRef.current);
    }
    redraw();
  };
  /** Flips or turns a quarter: the transform being made, or the selection (or layer) at once. */
  const reshape = (label: string, change: (t: Placement) => Placement) => {
    const was = lift.current;
    const L = was ?? beginLift(label);
    if (!L) return;
    place(change(L.t));
    if (!was) commitLift();
  };
  /** What the pointer is over while transforming: a handle, inside (move) or outside (turn). */
  const grabAt = (sx: number, sy: number): { kind: 'move' | 'scale' | 'rotate'; hx: number; hy: number } | null => {
    const L = lift.current;
    if (!L) return null;
    const v = viewRef.current;
    const c = cornersOf(L.t, L.src.w, L.src.h).map(([x, y]) => [v.x + x * v.zoom, v.y + y * v.zoom] as [number, number]);
    for (const [hx, hy] of HANDLES) { const [x, y] = along(c, hx, hy); if (Math.abs(sx - x) <= 7 && Math.abs(sy - y) <= 7) return { kind: 'scale', hx, hy }; }
    return insidePolygon(c, sx, sy) ? { kind: 'move', hx: 0, hy: 0 } : { kind: 'rotate', hx: 0, hy: 0 };
  };
  const hintFor = (h: ReturnType<typeof grabAt>) => (!h ? '' : h.kind === 'scale' ? HANDLE_CURSOR[`${h.hx},${h.hy}`]! : h.kind);

  // Selecting.
  const finishDraft = () => {
    const d = draft.current;
    draft.current = null;
    if (!d) return;
    const [a, b] = [d.points[0]!, d.points[d.points.length - 1]!];
    const tiny = d.shape === 'lasso' ? d.points.length < 3 : Math.abs(a[0] - b[0]) < 1 || Math.abs(a[1] - b[1]) < 1;
    // A click without a drag lets go of the selection, as in every paint app.
    if (tiny) { if (d.mode === 'replace') select(null); redraw(); return; }
    select(combine(selRef.current, shapeMask(open.width, open.height, d.shape, d.points), d.mode));
  };
  const wandAt = (x: number, y: number, mode: SelectMode) => {
    if (!layer) return;
    const W = open.width, H = open.height;
    const data = (reference ?? layer).canvas.getContext('2d')!.getImageData(0, 0, W, H).data;
    select(combine(selRef.current, maskFrom(floodMask(data, W, H, x, y, tolerance, contiguous), W, H), mode));
  };
  /** The paint bucket: the area like the pixel clicked filled with the brush colour, on the marked layer, inside any selection. */
  const bucketAt = (x: number, y: number) => {
    const on = paint.layerToPaint();
    if (!usable(on)) return;
    if ((onMask && on === layer) || on.adjust) { paint.setMessage('The paint bucket fills a layer\'s own pixels: pick a picture layer.'); return; }
    const W = open.width, H = open.height;
    const from = reference ? reference.canvas : (bucketAll && asKept()) || on.canvas;
    const data = from.getContext('2d', { willReadFrequently: true })!.getImageData(0, 0, W, H).data;
    const got = bucketMask(data, W, H, x, y, tolerance, bucketGap);
    if (!got) return;
    const [r, g, b] = hexToRgb(brush.color) ?? [0, 0, 0];
    const over = blankCanvas(W, H);
    const og = over.getContext('2d')!;
    const img = og.createImageData(W, H);
    for (let i = 0; i < W * H; i++) if (got.mask[i]) { img.data[i * 4] = r; img.data[i * 4 + 1] = g; img.data[i * 4 + 2] = b; img.data[i * 4 + 3] = 255; }
    og.putImageData(img, 0, 0);
    if (selRef.current) clipTo(og, selRef.current);
    setBrush({ recent: withRecent(brush.recent, brush.color) });
    const shape = selRef.current ? null : traceOf(got.mask, W, H);
    let area = 0;
    for (const m of got.mask) if (m) area++;
    commitOver(on, over, brush.opacity / 100, false, got.box, 'Fill', false, (was) => (shape ? [...was, { kind: 'fill', color: brush.color, alpha: brush.opacity / 100, at: [Math.floor(x), Math.floor(y)], tolerance, gap: bucketGap, shape: simplify(shape, 0.7), area }] : null));
  };
  const fillGradient = (G: NonNullable<typeof grad.current>) => {
    const gg = G.canvas.getContext('2d')!;
    gg.clearRect(0, 0, open.width, open.height);
    if (G.shape) {
      // Over the edges too in a picture that repeats: the same shape from each neighbor.
      const by = repeats ? [-1, 0, 1] : [0];
      for (const i of by) for (const j of by) {
        const dx = i * open.width, dy = j * open.height;
        paintShape(gg, G.shape, { x: G.a.x + dx, y: G.a.y + dy }, { x: G.b.x + dx, y: G.b.y + dy }, size, G.onMask ? '#000000' : brush.color, mark.filled);
      }
      if (selRef.current) clipTo(gg, selRef.current);
      return;
    }
    const [r, gn, bl] = hexToRgb(brush.color) ?? [0, 0, 0];
    const lg = gg.createLinearGradient(G.a.x, G.a.y, G.b.x, G.b.y);
    lg.addColorStop(0, `rgba(${r},${gn},${bl},1)`);
    lg.addColorStop(1, `rgba(${r},${gn},${bl},0)`);
    gg.fillStyle = lg;
    gg.fillRect(0, 0, open.width, open.height);
    if (selRef.current) clipTo(gg, selRef.current);
  };
  return {
    beginLift, place, cancelLift, commitLift, reshape, grabAt, hintFor, finishDraft, wandAt, bucketAt, fillGradient,
  };
}

export type WithMovingPieces = WithStrokes & ReturnType<typeof movingPieces>;
