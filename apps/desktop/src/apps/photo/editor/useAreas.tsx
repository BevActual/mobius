/** Where an adjustment works: brushed areas, and a subject or sky found in the photo. */
import { useRef, useEffect, useState, type MouseEvent as ReactMouseEvent, type PointerEvent as ReactPointerEvent } from 'react';
import { type Stroke, brushMask, isFound, gridMask, skyMask, base64ToBytes, type MaskGrid, toGrid, averageAround, neutralBalance, MAX_STROKES, MAX_POINTS } from '../photo-edit';
import { render } from '../photo-file';
import { drawMask, toBase64 } from './parts';
import type { WithPlacedPictures } from './placedPictures';

export function useAreas(w: WithPlacedPictures) {
  const {
    sel, tab, before, paint, shown, img, geometry, cropping, edits, photos, setPicking, set,
  } = w;
  // Painting a brush area: the stroke being drawn is kept here, so each move adds to it even before the edits it
  // made last have come back.
  const painting = sel?.area.kind === 'brush' && tab === 'adjust' && !before;
  const stroke = useRef<{ at: number; id: string; s: Stroke; x: number; y: number } | null>(null);
  const brushRing = useRef<HTMLSpanElement>(null);
  const maskCanvas = useRef<HTMLCanvasElement>(null);
  const strokesKey = painting && paint.show ? JSON.stringify(sel!.area.strokes) : '';
  useEffect(() => {
    const c = maskCanvas.current;
    const pic = shown.current;
    if (!c || !pic || !strokesKey || !sel) return;
    const id = requestAnimationFrame(() => drawMask(c, pic, (w, h) => brushMask(sel.area.strokes, w, h)));
    return () => cancelAnimationFrame(id);
  }, [strokesKey, img, geometry.crop.w, geometry.crop.h, geometry.turns]); // eslint-disable-line react-hooks/exhaustive-deps
  // A found subject or sky: shown tinted over the picture while it is chosen, as the brush's strokes are.
  const found = sel && isFound(sel.area.kind) && tab === 'adjust' && !before && !cropping ? sel.area : null;
  const foundCanvas = useRef<HTMLCanvasElement>(null);
  const foundKey = found?.grid && paint.show ? `${found.kind}:${found.grid.w}x${found.grid.h}:${found.invert}:${found.grid.data.reduce((n, v, i) => (n + v * (i + 1)) % 1000003, 0)}` : '';
  useEffect(() => {
    const c = foundCanvas.current;
    const pic = shown.current;
    if (!c || !pic || !foundKey || !found?.grid) return;
    const grid = found.grid, invert = found.invert;
    const id = requestAnimationFrame(() => drawMask(c, pic, (w, h) => { const m = gridMask(grid, w, h); return invert ? m.map((v) => 1 - v) : m; }));
    return () => cancelAnimationFrame(id);
  }, [foundKey, img, geometry.crop.w, geometry.crop.h, geometry.turns]); // eslint-disable-line react-hooks/exhaustive-deps
  const [finding, setFinding] = useState<'subject' | 'sky' | null>(null);
  /** Finds the subject or the sky in the picture as cropped and retouched, before any adjustment. */
  const lookFor = async (kind: 'subject' | 'sky', quiet = false): Promise<MaskGrid | null> => {
    if (!img) return null;
    const pic = render(img, 320, { ...edits, adjustments: [] });
    const { width: w, height: h } = pic;
    const rgba = pic.getContext('2d')!.getImageData(0, 0, w, h).data;
    let mask: Uint8Array | null;
    if (kind === 'sky') mask = skyMask(rgba, w, h);
    else {
      const rgb = new Uint8Array(w * h * 3);
      for (let i = 0, j = 0; i < rgba.length; i += 4, j += 3) { rgb[j] = rgba[i]!; rgb[j + 1] = rgba[i + 1]!; rgb[j + 2] = rgba[i + 2]!; }
      const got = await photos.findSubject(toBase64(rgb), w, h, quiet);
      mask = got ? base64ToBytes(got) : null;
    }
    return mask && mask.length === w * h ? toGrid(mask, w, h) : null;
  };
  /** Looks for it, and makes it where the chosen adjustment applies. */
  const findArea = async (kind: 'subject' | 'sky') => {
    if (!img || !sel) return;
    const id = sel.id;
    setFinding(kind);
    try {
      const grid = await lookFor(kind);
      if (!grid) return;
      const next = structuredClone(edits);
      const a = next.adjustments.find((x) => x.id === id);
      if (!a) return;
      a.area.kind = kind;
      a.area.grid = grid;
      photos.change(next, `area:${id}`);
    } finally { setFinding(null); }
  };
  /** The eyedropper's click: the colour there, as it comes to the chosen adjustment, made grey by its Warmth and Tint. */
  const pickNeutral = (e: ReactMouseEvent) => {
    setPicking(false);
    if (!img || !sel) return;
    const box = e.currentTarget.getBoundingClientRect();
    const u = (e.clientX - box.left) / box.width, v = (e.clientY - box.top) / box.height;
    const at = edits.adjustments.findIndex((a) => a.id === sel.id);
    const pic = render(img, 800, { ...edits, adjustments: edits.adjustments.slice(0, Math.max(0, at)) });
    const data = pic.getContext('2d')!.getImageData(0, 0, pic.width, pic.height).data;
    const [r, g, b] = averageAround(data, pic.width, pic.height, u * (pic.width - 1), v * (pic.height - 1), 2);
    const { warmth, tint } = neutralBalance(r, g, b, sel);
    set('balance', (a) => { a.warmth = warmth; a.tint = tint; });
  };
  const brushAt = (e: ReactPointerEvent) => {
    const box = e.currentTarget.getBoundingClientRect();
    const u = (e.clientX - box.left) / box.width, v = (e.clientY - box.top) / box.height;
    const ring = brushRing.current;
    if (ring) {
      const d = (paint.size / 1000) * Math.max(box.width, box.height) * 2;
      Object.assign(ring.style, { left: `${e.clientX - box.left - d / 2}px`, top: `${e.clientY - box.top - d / 2}px`, width: `${d}px`, height: `${d}px`, display: 'block' });
    }
    return { u: Math.min(1.5, Math.max(-0.5, u)), v: Math.min(1.5, Math.max(-0.5, v)), long: Math.max(box.width, box.height), box };
  };
  const round4 = (n: number) => Math.round(n * 10000) / 10000;
  const putStroke = () => {
    const d = stroke.current;
    if (!d) return;
    set(`brush:${d.at}`, (a) => { a.area.strokes[d.at] = { ...d.s, points: [...d.s.points] }; });
  };
  const brushDown = (e: ReactPointerEvent) => {
    if (e.button !== 0 || !sel || sel.area.strokes.length >= MAX_STROKES) return;
    e.preventDefault();
    (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
    const { u, v, box } = brushAt(e);
    const erase = paint.erase !== e.altKey;
    const s: Stroke = { r: paint.size / 1000, soft: paint.soft / 100, amount: paint.amount / 100, ...(erase ? { erase: true as const } : {}), points: [round4(u), round4(v)] };
    stroke.current = { at: sel.area.strokes.length, id: sel.id, s, x: u * box.width, y: v * box.height };
    putStroke();
  };
  const brushMove = (e: ReactPointerEvent) => {
    const { u, v, long, box } = brushAt(e);
    const d = stroke.current;
    if (!d || d.id !== sel?.id || d.s.points.length >= MAX_POINTS * 2) return;
    // A point each time the brush has moved a quarter of its radius, so a stroke stays small on disk.
    const x = u * box.width, y = v * box.height;
    if (Math.hypot(x - d.x, y - d.y) < Math.max(1, (d.s.r * long) / 4)) return;
    d.x = x; d.y = y;
    d.s.points.push(round4(u), round4(v));
    putStroke();
  };
  const brushUp = () => { stroke.current = null; };
  return {
    painting, brushRing, maskCanvas, found, foundCanvas, finding, findArea, lookFor, pickNeutral, brushAt, round4, brushDown,
    brushMove, brushUp,
  };
}

export type WithAreas = WithPlacedPictures & ReturnType<typeof useAreas>;
