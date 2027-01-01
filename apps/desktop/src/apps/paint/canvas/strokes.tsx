/** The brush's marks: dabs, lines, shapes and cloning, and laying them on the layer. */
import { useRef } from 'react';
import { type Dab, dabsAlong, hexOf, stabilise, clipRect } from '../paint-doc';
import { type LineMark, simplify, type Mark } from '../paint-marks';
import { onPath, along as howFar } from '../paint-between';
import { runMedia, stampDabs } from '../paint-brush';
import { textBox } from '../paint-text';
import { clipTo, type Box } from '../paint-select';
import { smudgeDab } from '../paint-smudge';
import { liquifyDab } from '../paint-liquify';
import { shapePath } from '../paint-quickshape';
import { symmetric } from '../paint-symmetry';
import { within } from '../paint-repeat';
import { covers } from '../paint-timeline';
import { type PaintLayer, blankCanvas } from '../usePaint';
import { HANDLE_REACH, SMUDGE_SPACING } from './parts';
import type { WithCanvasDrawing } from './useCanvasDrawing';

export function strokes(w: WithCanvasDrawing) {
  const {
    paint, viewRef, stroke, open, redraw, asKept, setBrush, selRef, anim, repeats, typingRef, setTyping, layer,
  } = w;
  /** The in-between drawing (from 1) whose dot on the path is under a place on the screen; 0 for none. */
  const bending = useRef(0);
  const betweenDot = (sx: number, sy: number): number => {
    const B = paint.between?.kind === 'between' ? paint.between : null, v = viewRef.current;
    if (!B) return 0;
    for (let i = 1; i <= B.count; i++) {
      const [x, y] = onPath(B.motion, B.mid, howFar(i, B.count, B.ease));
      if (Math.hypot(v.x + x * v.zoom - sx, v.y + y * v.zoom - sy) <= HANDLE_REACH) return i;
    }
    return 0;
  };
  /** QuickShape: the stroke so far put back as the clean shape it was meant to be. */
  const drawShape = (s: NonNullable<typeof stroke.current>) => {
    if (!s.shape) return;
    s.canvas.getContext('2d')!.clearRect(0, 0, open.width, open.height);
    s.media?.stroke.clear();
    s.bounds = { x0: Infinity, y0: Infinity, x1: -Infinity, y1: -Infinity };
    const width = s.raw.width, pressure = s.raw.pressure;
    const pts = shapePath(s.shape, 2);
    if (s.trail) s.trail = pts.map((q) => [q.x, q.y, width, pressure ?? 1]);
    let last: Dab = { ...pts[0]!, width, pressure }, carry = 0;
    stamp(s, dabsAlong(last, last, 0, s.brush.settings.spacing).dabs);
    for (const q of pts.slice(1)) {
      const to: Dab = { ...q, width, pressure };
      const along = dabsAlong(last, to, carry, s.brush.settings.spacing);
      stamp(s, along.dabs);
      carry = along.carry; last = to;
    }
    s.last = last;
    redraw();
  };
  const pick = (atX: number, atY: number) => {
    const x = repeats ? within(atX, open.width) : atX, y = repeats ? within(atY, open.height) : atY;
    if (x < 0 || y < 0 || x >= open.width || y >= open.height) return;
    const from = asKept();
    if (!from) return;
    const d = from.getContext('2d')!.getImageData(Math.floor(x), Math.floor(y), 1, 1).data;
    if (d[3]! > 0) setBrush({ color: hexOf(d[0]!, d[1]!, d[2]!) });
  };
  const stamp = (s: NonNullable<typeof stroke.current>, dabs: readonly Dab[]) => {
    const S = s.smudge;
    if (S) {
      // Smudge changes the layer as it goes: each dab drags what the brush carries on to the next.
      let box: { x0: number; y0: number; x1: number; y1: number } | null = null;
      for (const d of dabs) {
        const L = S.liquify;
        if (L) {
          // Liquify moves the pixels under each dab: push by the way from the dab before, the rest about its centre.
          const b = liquifyDab(S.data.data, S.data.width, S.data.height, L.mode, { x: d.x, y: d.y, r: d.width / 2 }, L.from, S.hardness, S.strength, S.inside, L.reverse);
          L.from = { x: d.x, y: d.y };
          if (b) box = box ? { x0: Math.min(box.x0, b.x0), y0: Math.min(box.y0, b.y0), x1: Math.max(box.x1, b.x1), y1: Math.max(box.y1, b.y1) } : b;
          continue;
        }
        const r = smudgeDab(S.data.data, S.data.width, S.data.height, S.carried, { x: d.x, y: d.y, r: d.width / 2 }, S.R, S.hardness, S.strength, S.inside);
        S.carried = r.carried;
        if (r.box) box = box ? { x0: Math.min(box.x0, r.box.x0), y0: Math.min(box.y0, r.box.y0), x1: Math.max(box.x1, r.box.x1), y1: Math.max(box.y1, r.box.y1) } : r.box;
      }
      if (!box) return;
      s.layer.canvas.getContext('2d')!.putImageData(S.data, 0, 0, box.x0, box.y0, box.x1 - box.x0 + 1, box.y1 - box.y0 + 1);
      s.bounds.x0 = Math.min(s.bounds.x0, box.x0); s.bounds.y0 = Math.min(s.bounds.y0, box.y0);
      s.bounds.x1 = Math.max(s.bounds.x1, box.x1 + 1); s.bounds.y1 = Math.max(s.bounds.y1, box.y1 + 1);
      return;
    }
    const sg = s.canvas.getContext('2d')!;
    const all = s.sym ? symmetric(dabs, s.sym, open.width, open.height) : dabs;
    const b = s.media ? runMedia(sg, s.media, s.brush.settings, all, dabs.length ? all.length / dabs.length : 1) : stampDabs(sg, s.brush, all, undefined, s.repeats ? { w: open.width, h: open.height } : null);
    if (b) painted(s, b);
  };
  /** What a stroke has just laid: kept inside the selection, and counted in its bounds. */
  const painted = (s: NonNullable<typeof stroke.current>, b: { x0: number; y0: number; x1: number; y1: number }) => {
    const sg = s.canvas.getContext('2d')!;
    // Painting keeps inside the selection.
    if (selRef.current && b.x1 > b.x0) clipTo(sg, selRef.current, { x: Math.floor(b.x0), y: Math.floor(b.y0), w: Math.ceil(b.x1 - b.x0) + 2, h: Math.ceil(b.y1 - b.y0) + 2 });
    s.bounds.x0 = Math.min(s.bounds.x0, b.x0); s.bounds.y0 = Math.min(s.bounds.y0, b.y0);
    s.bounds.x1 = Math.max(s.bounds.x1, b.x1); s.bounds.y1 = Math.max(s.bounds.y1, b.y1);
  };
  /** The stroke on to `to`: through the stabiliser (unless `exact`), then dabs spaced along the way. */
  const lineTo = (s: NonNullable<typeof stroke.current>, to: Dab, exact = false) => {
    const at = exact ? to : { ...to, ...stabilise(s.last, to, s.brush.settings.stabiliser) };
    const along = dabsAlong(s.last, at, s.carry, s.smudge ? Math.min(s.brush.settings.spacing, SMUDGE_SPACING) : s.brush.settings.spacing);
    stamp(s, along.dabs);
    s.carry = along.carry;
    s.last = at;
    s.trail?.push([at.x, at.y, at.width, at.pressure ?? 1]);
  };
  /** The line just drawn as a drawing keeps it, and its copies when the brush is mirrored. */
  const linesOf = (s: NonNullable<typeof stroke.current>): LineMark[] => {
    const points = simplify(s.trail!, 0.25);
    const { stabiliser: _s, ...settings } = s.brush.settings;
    const line = { kind: 'line' as const, brush: { ...settings, stabiliser: 0 }, color: s.brush.color, alpha: s.alpha, erase: s.erase };
    if (!s.sym) return [{ ...line, points }];
    const all = points.map(([x, y, width, pressure]) => symmetric([{ x, y, width, pressure }], s.sym!, open.width, open.height));
    return all[0]!.map((_, i) => ({ ...line, points: all.map((c) => [c[i]!.x, c[i]!.y, c[i]!.width, c[i]!.pressure ?? 1] as const) }));
  };
  /** Whether the marked layer can be changed now; says why not when it can't. */
  const usable = (l: PaintLayer | null): l is PaintLayer => {
    if (!l) return false;
    if (anim && l.cel && !covers(l.cel, paint.playhead.frame)) { paint.setMessage(`There is no drawing on frame ${paint.playhead.frame} yet. Draw there with the brush, or press N.`); return false; }
    if (!l.visible || l.locked) { paint.setMessage(l.locked ? `${l.name} is locked.` : `${l.name} is hidden: show it to change it.`); return false; }
    if (l.adjust && !l.mask) { paint.setMessage(`${l.name} is an adjustment layer: add a mask to paint where it applies.`); return false; }
    if (l.text && !(paint.editMask && l.mask)) { paint.setMessage(`${l.name} is text: edit it with the Text tool, or right-click it in Layers and choose Turn into pixels to paint on it.`); return false; }
    return true;
  };
  /** The clone stamp's copy: the layer as it was, moved by the offset, kept only where the stroke went. */
  const cloned = (mask: HTMLCanvasElement, c: { from: HTMLCanvasElement; dx: number; dy: number }) => {
    const out = blankCanvas(open.width, open.height);
    const og = out.getContext('2d')!;
    og.drawImage(c.from, c.dx, c.dy);
    og.globalCompositeOperation = 'destination-in';
    og.drawImage(mask, 0, 0);
    return out;
  };
  // Text: typing on the picture, then kept as a text layer.
  const commitTyping = () => {
    const t = typingRef.current;
    if (!t) return;
    typingRef.current = null;
    setTyping(null);
    const blank = !t.spec.text.trim();
    if (t.id === null) { if (!blank) paint.addTextLayer(t.spec); }
    else if (blank) paint.deleteLayer(t.id);
    else {
      const was = paint.layers.find((l) => l.id === t.id)?.text;
      if (was && JSON.stringify(was) !== JSON.stringify(t.spec)) paint.setTextLayer(t.id, t.spec);
    }
    redraw();
  };
  /** The top text layer whose words are under (`x`, `y`). */
  const textAt = (x: number, y: number) => paint.layers.find((l) => {
    if (!l.text || !l.visible) return false;
    const b = textBox(l.text);
    return x >= b.x - 4 && x <= b.x + b.w + 4 && y >= b.y - 4 && y <= b.y + b.h + 4;
  });
  /** Draws `over` on to `target` (inside `area`) as one step that can be undone. */
  const commitOver = (target: PaintLayer, over: HTMLCanvasElement, alpha: number, erase: boolean, area: { x0: number; y0: number; x1: number; y1: number }, label: string, onMask = false, remark?: (was: readonly Mark[]) => readonly Mark[] | null) => {
    const r = clipRect(area, open.width, open.height);
    if (!r) { redraw(); return; }
    const pixels = onMask && target.mask ? target.mask : target.canvas;
    const g = pixels.getContext('2d')!;
    const before = g.getImageData(r.x, r.y, r.w, r.h);
    g.save();
    g.globalAlpha = alpha;
    g.globalCompositeOperation = erase ? 'destination-out' : 'source-over';
    g.drawImage(over, 0, 0);
    g.restore();
    const after = g.getImageData(r.x, r.y, r.w, r.h);
    paint.recordPixels(target, r.x, r.y, before, after, pixels === target.canvas ? label : `${label} on mask`, pixels, pixels === target.canvas ? remark : undefined);
  };
  /** Whether painting goes on the marked layer's mask: then the brush hides the layer and the eraser shows it again. */
  const onMask = !!(layer?.mask && (paint.editMask || layer.adjust));
  const boxArea = (b: Box) => ({ x0: b.x, y0: b.y, x1: b.x + b.w, y1: b.y + b.h });
  const whole = () => ({ x0: 0, y0: 0, x1: open.width, y1: open.height });
  return {
    bending, betweenDot, drawShape, pick, stamp, painted, lineTo, linesOf, usable, cloned, commitTyping, textAt,
    commitOver, onMask, boxArea, whole,
  };
}

export type WithStrokes = WithCanvasDrawing & ReturnType<typeof strokes>;
