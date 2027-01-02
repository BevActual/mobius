/** Drawing the picture on the screen, with its guides, selection and what is under way. */
import { useCallback, useRef, useEffect } from 'react';
import { pixelSquare } from '../paint-doc';
import { onPath, along as howFar } from '../paint-between';
import { applyPlacement, cornersOf } from '../paint-select';
import { symmetryGuides } from '../paint-symmetry';
import { perspectiveGuides, pointsIn } from '../paint-perspective';
import { composite, masked, textCanvas, blankCanvas, type PaintLayer } from '../usePaint';
import { GRID_ZOOM, antsPattern, outlineOf, HANDLES, along } from './parts';
import type { WithPaintView } from './usePaintView';
import type { Later } from './later';

export function useCanvasDrawing(w: WithPaintView, later: Later) {
  const {
    screen, box, viewRef, stroke, grad, lift, flat, open, typingRef, textDrag, viewLayers, paint, painting, grid,
    selRef, draft, pointer, shownTool, cloneOffset, cloneFrom, symmetry, repeats, persp, pixelBrush, size, sel, lifting, typing,
    view, host, angleRef,
  } = w;
  // Drawing: the picture flattened (again only when its pixels change), then put on screen at the view.
  const draw = useCallback(() => {
    const { cloned } = later;
    const c = screen.current;
    if (!c || !box.w) return;
    const dpr = window.devicePixelRatio || 1;
    if (c.width !== Math.round(box.w * dpr) || c.height !== Math.round(box.h * dpr)) { c.width = Math.round(box.w * dpr); c.height = Math.round(box.h * dpr); }
    const g = c.getContext('2d')!;
    g.setTransform(dpr, 0, 0, dpr, 0, 0);
    g.clearRect(0, 0, box.w, box.h);
    const v = viewRef.current;
    const s = stroke.current ?? grad.current;
    const L = lift.current;
    const reuse = flat.current?.width === open.width && flat.current.height === open.height ? flat.current : undefined;
    const T = typingRef.current, D = textDrag.current;
    flat.current = composite(viewLayers, open.width, open.height, reuse, T?.id ? {
      // The words being typed show in the text box over the picture, not twice.
      id: T.id,
      draw: () => undefined,
    } : D ? {
      id: D.id,
      draw: (fg, l) => { fg.globalAlpha = l.opacity; fg.globalCompositeOperation = l.blend; fg.drawImage(masked(l, textCanvas(D.spec, open.width, open.height)), 0, 0); },
    } : L ? {
      id: L.layer.id,
      draw: (fg, l) => {
        // The layer without the lifted pixels, and them where they are going.
        const tmp = blankCanvas(open.width, open.height);
        const tg = tmp.getContext('2d')!;
        tg.drawImage(L.base, 0, 0);
        tg.save();
        applyPlacement(tg, L.t, L.src.w, L.src.h);
        tg.imageSmoothingQuality = 'high';
        tg.drawImage(L.content, 0, 0);
        tg.restore();
        fg.globalAlpha = l.opacity; fg.globalCompositeOperation = l.blend;
        fg.drawImage(masked(l, tmp), 0, 0);
      },
    } : s ? (() => {
      // The layer's pixels (or its mask) with the stroke on it so far.
      const stroked = (on: HTMLCanvasElement) => {
        const tmp = blankCanvas(open.width, open.height);
        const tg = tmp.getContext('2d')!;
        tg.drawImage(on, 0, 0);
        tg.globalAlpha = s.alpha;
        tg.globalCompositeOperation = s.erase ? 'destination-out' : 'source-over';
        tg.drawImage('clone' in s && s.clone ? cloned(s.canvas, s.clone) : s.canvas, 0, 0);
        return tmp;
      };
      return {
        id: s.layer.id,
        // On a mask, the layer is joined as ever with the mask as it is so far (an adjustment layer too).
        asLayer: s.onMask ? (l: PaintLayer) => (l.mask ? { ...l, mask: stroked(l.mask), maskOff: false } : null) : undefined,
        draw: (fg: CanvasRenderingContext2D, l: PaintLayer) => { fg.globalAlpha = l.opacity; fg.globalCompositeOperation = l.blend; fg.drawImage(masked(l, stroked(l.canvas)), 0, 0); },
      };
    })() : undefined, paint.version);
    const w = open.width * v.zoom, h = open.height * v.zoom;
    // See-through parts show a checkerboard, as every paint app does.
    g.save();
    g.beginPath();
    // A picture that repeats goes on past its edges, over the whole view.
    if (repeats) g.rect(0, 0, box.w, box.h); else g.rect(v.x, v.y, w, h);
    g.clip();
    const cell = 8, left = repeats ? -Infinity : 0, top = left, right = repeats ? Infinity : w, bottom = repeats ? Infinity : h;
    g.fillStyle = '#ffffff'; g.fillRect(0, 0, box.w, box.h);
    g.fillStyle = '#e6e6e6';
    for (let y = Math.max(top, Math.floor(-v.y / cell)) * cell; y < Math.min(bottom, box.h - v.y); y += cell) {
      for (let x = Math.floor(Math.max(left, Math.floor(-v.x / cell)) / 2) * 2 * cell + (Math.abs(y / cell) % 2) * cell; x < Math.min(right, box.w - v.x); x += cell * 2) g.fillRect(v.x + x, v.y + y, cell, cell);
    }
    g.imageSmoothingEnabled = v.zoom < 2;
    g.imageSmoothingQuality = 'high';
    if (repeats) {
      // One fill, not copies side by side: those would meet in faint lines that are not in the picture.
      const copies = g.createPattern(flat.current, 'repeat')!;
      copies.setTransform(new DOMMatrix().translate(v.x, v.y).scale(v.zoom));
      g.fillStyle = copies; g.fillRect(0, 0, box.w, box.h);
    } else g.drawImage(flat.current, v.x, v.y, w, h);
    // The painting being made, over the picture it is made from.
    if (painting.current) g.drawImage(painting.current.canvas, v.x, v.y, w, h);
    // The pixel grid, close up (pixel art).
    if (grid && v.zoom >= GRID_ZOOM) {
      g.beginPath();
      const x0 = Math.max(0, Math.floor(-v.x / v.zoom)), x1 = Math.min(open.width, Math.ceil((box.w - v.x) / v.zoom));
      const y0 = Math.max(0, Math.floor(-v.y / v.zoom)), y1 = Math.min(open.height, Math.ceil((box.h - v.y) / v.zoom));
      for (let x = x0; x <= x1; x++) { const sx = Math.round(v.x + x * v.zoom) + 0.5; g.moveTo(sx, v.y + y0 * v.zoom); g.lineTo(sx, v.y + y1 * v.zoom); }
      for (let y = y0; y <= y1; y++) { const sy = Math.round(v.y + y * v.zoom) + 0.5; g.moveTo(v.x + x0 * v.zoom, sy); g.lineTo(v.x + x1 * v.zoom, sy); }
      g.lineWidth = 1; g.strokeStyle = 'rgba(128,128,128,0.35)'; g.stroke();
    }
    g.restore();
    const scr = (x: number, y: number): [number, number] => [v.x + x * v.zoom, v.y + y * v.zoom];
    const ants = (path: () => void) => {
      g.save();
      g.lineWidth = 1;
      g.setLineDash([]); g.strokeStyle = 'rgba(255,255,255,0.95)'; g.beginPath(); path(); g.stroke();
      g.setLineDash([4, 4]); g.strokeStyle = 'rgba(0,0,0,0.9)'; g.beginPath(); path(); g.stroke();
      g.restore();
    };
    // The selection's outline, at the view's zoom.
    const cur = selRef.current;
    if (cur && !L) {
      g.save();
      g.translate(v.x, v.y); g.scale(v.zoom, v.zoom);
      g.lineWidth = 1 / v.zoom;
      // The outline is many short pieces, so a dash pattern would start again on each: diagonal black and white
      // stripes laid over the view give the marching-ants look whatever the pieces.
      const ants = antsPattern(g);
      ants.setTransform(new DOMMatrix().scale(1 / v.zoom).translate(-v.x, -v.y));
      g.strokeStyle = ants; g.stroke(outlineOf(cur));
      g.restore();
    }
    // A selection being drawn.
    const d = draft.current;
    if (d && d.points.length) {
      const [a, b] = [d.points[0]!, d.points[d.points.length - 1]!];
      ants(() => {
        if (d.shape === 'lasso') d.points.forEach(([x, y], i) => { const [px, py] = scr(x, y); if (i) g.lineTo(px, py); else g.moveTo(px, py); });
        else {
          const [x0, y0] = scr(Math.min(a[0], b[0]), Math.min(a[1], b[1])), [x1, y1] = scr(Math.max(a[0], b[0]), Math.max(a[1], b[1]));
          if (d.shape === 'rect') g.rect(x0 + 0.5, y0 + 0.5, x1 - x0, y1 - y0);
          else g.ellipse((x0 + x1) / 2, (y0 + y1) / 2, (x1 - x0) / 2, (y1 - y0) / 2, 0, 0, Math.PI * 2);
        }
      });
    }
    // The gradient's line while it is dragged.
    const gr = grad.current;
    if (gr && !gr.shape) ants(() => { const [ax, ay] = scr(gr.a.x, gr.a.y), [bx, by] = scr(gr.b.x, gr.b.y); g.moveTo(ax, ay); g.lineTo(bx, by); });
    // The transform's box and handles.
    if (L) {
      const c = cornersOf(L.t, L.src.w, L.src.h).map(([x, y]) => scr(x, y));
      ants(() => { c.forEach(([x, y], i) => (i ? g.lineTo(x, y) : g.moveTo(x, y))); g.closePath(); });
      g.save();
      g.fillStyle = '#ffffff'; g.strokeStyle = 'rgba(0,0,0,0.85)'; g.lineWidth = 1;
      for (const [hx, hy] of HANDLES) { const [x, y] = along(c, hx, hy); g.fillRect(x - 4, y - 4, 8, 8); g.strokeRect(x - 3.5, y - 3.5, 7, 7); }
      g.restore();
    }
    // The path the in-between drawings go along, a dot for each: drag one to bend it.
    const B = paint.between?.kind === 'between' ? paint.between : null;
    if (B && !paint.playhead.playing) {
      const at = (u: number) => { const [x, y] = onPath(B.motion, B.mid, u); return scr(x, y); };
      g.save();
      for (const [c, width] of [['rgba(0,0,0,0.45)', 3.5], ['rgba(255,255,255,0.95)', 1.5]] as const) {
        g.strokeStyle = c; g.lineWidth = width; g.beginPath();
        for (let i = 0; i <= 32; i++) g.lineTo(...at(i / 32));
        g.stroke();
      }
      g.lineWidth = 1.5;
      for (let i = 0; i <= B.count + 1; i++) {
        const end = i === 0 || i > B.count, now = !end && B.ids[i - 1] === paint.current;
        g.fillStyle = end ? '#d9582b' : now ? '#1b1b1a' : '#ffffff'; g.strokeStyle = end || now ? '#ffffff' : 'rgba(0,0,0,0.75)';
        g.beginPath(); g.arc(...at(end ? (i ? 1 : 0) : howFar(i, B.count, B.ease)), end ? 6 : 4.5, 0, Math.PI * 2); g.fill(); g.stroke();
      }
      g.restore();
    }
    // The brush's outline where the pointer is.
    const p = pointer.current;
    // Where the clone stamp copies from.
    if (p && shownTool === 'clone') {
      const off = cloneOffset.current, from = cloneFrom.current;
      const src = off ? { x: p.x - off.dx * v.zoom, y: p.y - off.dy * v.zoom } : from ? { x: v.x + from.x * v.zoom, y: v.y + from.y * v.zoom } : null;
      if (src) {
        g.save();
        g.lineWidth = 1;
        for (const [c, o] of [['rgba(255,255,255,0.95)', 1], ['rgba(0,0,0,0.85)', 0]] as const) {
          g.strokeStyle = c; g.beginPath();
          g.moveTo(src.x - 8 + o, src.y + o); g.lineTo(src.x + 8 + o, src.y + o); g.moveTo(src.x + o, src.y - 8 + o); g.lineTo(src.x + o, src.y + 8 + o);
          g.stroke();
        }
        g.restore();
      }
    }
    // Where the picture itself ends, among its copies.
    if (repeats) {
      g.save();
      g.lineWidth = 1; g.setLineDash([6, 6]);
      for (const [c, off] of [['rgba(255,255,255,0.7)', 6], ['rgba(0,0,0,0.45)', 0]] as const) { g.strokeStyle = c; g.lineDashOffset = off; g.strokeRect(Math.round(v.x) - 0.5, Math.round(v.y) - 0.5, Math.round(w) + 1, Math.round(h) + 1); }
      g.restore();
    }
    // Symmetry's lines, faint and dashed, while the brush or eraser is out.
    if ((shownTool === 'brush' || shownTool === 'eraser') && symmetry !== 'off') {
      g.save();
      g.beginPath(); g.rect(v.x, v.y, open.width * v.zoom, open.height * v.zoom); g.clip();
      g.lineWidth = 1; g.setLineDash([6, 6]);
      for (const [c, off] of [['rgba(255,255,255,0.7)', 6], ['rgba(0,0,0,0.45)', 0]] as const) {
        g.strokeStyle = c; g.lineDashOffset = off; g.beginPath();
        for (const [x1, y1, x2, y2] of symmetryGuides(symmetry, open.width, open.height)) { g.moveTo(v.x + x1 * v.zoom, v.y + y1 * v.zoom); g.lineTo(v.x + x2 * v.zoom, v.y + y2 * v.zoom); }
        g.stroke();
      }
      g.restore();
    }
    // Perspective: faint lines fanning out of each vanishing point, the horizon a little stronger, and the points as
    // handles to drag (they may sit past the picture's edges).
    if ((shownTool === 'brush' || shownTool === 'eraser') && persp.kind !== 'off') {
      const guides = perspectiveGuides(persp, open.width, open.height);
      g.save();
      g.beginPath(); g.rect(v.x, v.y, open.width * v.zoom, open.height * v.zoom); g.clip();
      g.lineWidth = 1;
      guides.forEach(([x1, y1, x2, y2], i) => {
        for (const [c, o] of [['rgba(255,255,255,0.35)', 1], [i === 0 ? 'rgba(0,0,0,0.5)' : 'rgba(0,0,0,0.22)', 0]] as const) {
          g.strokeStyle = c; g.beginPath();
          g.moveTo(v.x + x1 * v.zoom + o, v.y + y1 * v.zoom + o); g.lineTo(v.x + x2 * v.zoom + o, v.y + y2 * v.zoom + o);
          g.stroke();
        }
      });
      g.restore();
      for (const q of pointsIn(persp, open.width, open.height)) {
        const [hx, hy] = scr(q.x, q.y);
        g.lineWidth = 1.5;
        g.fillStyle = 'rgba(255,255,255,0.95)'; g.strokeStyle = 'rgba(0,0,0,0.7)';
        g.beginPath(); g.arc(hx, hy, 5.5, 0, Math.PI * 2); g.fill(); g.stroke();
        g.fillStyle = 'rgba(0,0,0,0.7)'; g.beginPath(); g.arc(hx, hy, 1.6, 0, Math.PI * 2); g.fill();
      }
    }
    if (p && pixelBrush && (shownTool === 'brush' || shownTool === 'eraser')) {
      // The Pixel brush shows the whole pixels it will paint.
      const q = pixelSquare((p.x - v.x) / v.zoom, (p.y - v.y) / v.zoom, size);
      const [sx, sy] = scr(q.x, q.y), side = q.w * v.zoom;
      g.lineWidth = 1;
      g.strokeStyle = 'rgba(0,0,0,0.6)'; g.strokeRect(Math.round(sx) - 0.5, Math.round(sy) - 0.5, side + 1, side + 1);
      g.strokeStyle = 'rgba(255,255,255,0.9)'; g.strokeRect(Math.round(sx) + 0.5, Math.round(sy) + 0.5, Math.max(0, side - 1), Math.max(0, side - 1));
    } else if (p && (shownTool === 'brush' || shownTool === 'eraser' || shownTool === 'smudge' || shownTool === 'liquify' || shownTool === 'clone' || shownTool === 'heal')) {
      const r = Math.max(1.5, (size * v.zoom) / 2);
      g.lineWidth = 1;
      g.strokeStyle = 'rgba(0,0,0,0.55)'; g.beginPath(); g.arc(p.x, p.y, r + 0.5, 0, Math.PI * 2); g.stroke();
      g.strokeStyle = 'rgba(255,255,255,0.9)'; g.beginPath(); g.arc(p.x, p.y, Math.max(0.5, r - 0.5), 0, Math.PI * 2); g.stroke();
    }
  }, [box.w, box.h, open.width, open.height, paint.layers, viewLayers, paint.version, shownTool, size, pixelBrush, sel, lifting, typing, symmetry, repeats, persp, grid]);
  const frame = useRef(0);
  // The frame draws with the newest `draw`, so a change made since asking (new layers, say) isn't drawn over.
  const drawRef = useRef(draw);
  drawRef.current = draw;
  const redraw = useCallback(() => { if (!frame.current) frame.current = requestAnimationFrame(() => { frame.current = 0; drawRef.current(); }); }, []);
  useEffect(() => { draw(); }, [draw, view, paint.version]);
  useEffect(() => () => cancelAnimationFrame(frame.current), []);

  /** A pointer's place on the canvas (`sx`, `sy`, before the view's turn) and in the picture (`x`, `y`). */
  const toPicture = (e: { clientX: number; clientY: number }) => {
    const c = screen.current!;
    const r = host.current!.getBoundingClientRect();
    const v = viewRef.current;
    const [dx, dy] = unturn(e.clientX - (r.left + r.width / 2), e.clientY - (r.top + r.height / 2));
    const sx = c.offsetWidth / 2 + dx, sy = c.offsetHeight / 2 + dy;
    return { sx, sy, x: (sx - v.x) / v.zoom, y: (sy - v.y) / v.zoom };
  };
  /** A screen movement as it is on the turned canvas. */
  const unturn = (dx: number, dy: number): [number, number] => {
    const a = (-angleRef.current * Math.PI) / 180;
    return a === 0 ? [dx, dy] : [dx * Math.cos(a) - dy * Math.sin(a), dx * Math.sin(a) + dy * Math.cos(a)];
  };
  return {
    redraw, toPicture, unturn,
  };
}

export type WithCanvasDrawing = WithPaintView & ReturnType<typeof useCanvasDrawing>;
