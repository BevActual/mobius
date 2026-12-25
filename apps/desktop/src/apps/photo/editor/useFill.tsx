/** Painting over something and having it filled anew. */
import { useState, useRef, useEffect, type PointerEvent as ReactPointerEvent } from 'react';
import { type Stroke, brushMask, MAX_STROKES, MAX_POINTS, type PhotoEdits, FILL_MAX, fillMasks, keepMasked, fillFileName, fillLayer } from '../photo-edit';
import { forgetPlaced, render, placedFor, loadImage } from '../photo-file';
import { apartId } from '../../../common/basics/apart-id';
import { drawMask, pngOf } from './parts';
import type { WithAreas } from './useAreas';

export function useFill(w: WithAreas) {
  const {
    tab, before, open, shown, img, geometry, brushAt, paint, round4, photos, setBusy, albumName, edits,
  } = w;
  // Generative fill: paint over a part, say what goes there, and the image model chosen in Settings fills it. Its
  // picture is kept beside the photo and placed over it as a layer, dashed until it is kept.
  const filling = tab === 'fill' && !before;
  const [fillStrokes, setFillStrokes] = useState<Stroke[]>([]);
  const [fillPrompt, setFillPrompt] = useState('');
  const [fillBusy, setFillBusy] = useState(false);
  const [fillMade, setFillMade] = useState<{ id: string; file: string; photo: string } | null>(null);
  const fillStroke = useRef<{ s: Stroke; x: number; y: number } | null>(null);
  const fillCanvas = useRef<HTMLCanvasElement>(null);
  useEffect(() => { setFillStrokes([]); setFillMade(null); }, [open?.path]);
  const fillKey = filling ? JSON.stringify(fillStrokes) : '';
  useEffect(() => {
    const c = fillCanvas.current, pic = shown.current;
    if (!c || !pic || !fillKey) return;
    const id = requestAnimationFrame(() => drawMask(c, pic, (w, h) => brushMask(fillStrokes, w, h)));
    return () => cancelAnimationFrame(id);
  }, [fillKey, img, geometry.crop.w, geometry.crop.h, geometry.turns]); // eslint-disable-line react-hooks/exhaustive-deps
  const fillDown = (e: ReactPointerEvent) => {
    if (e.button !== 0 || fillBusy || fillMade || fillStrokes.length >= MAX_STROKES) return;
    e.preventDefault();
    (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
    const { u, v, box } = brushAt(e);
    const erase = paint.erase !== e.altKey;
    const s: Stroke = { r: paint.size / 1000, soft: 0.3, amount: 1, ...(erase ? { erase: true as const } : {}), points: [round4(u), round4(v)] };
    fillStroke.current = { s, x: u * box.width, y: v * box.height };
    setFillStrokes((all) => [...all, { ...s, points: [...s.points] }]);
  };
  const fillMove = (e: ReactPointerEvent) => {
    const { u, v, long, box } = brushAt(e);
    const d = fillStroke.current;
    if (!d || d.s.points.length >= MAX_POINTS * 2) return;
    const x = u * box.width, y = v * box.height;
    if (Math.hypot(x - d.x, y - d.y) < Math.max(1, (d.s.r * long) / 4)) return;
    d.x = x; d.y = y;
    d.s.points.push(round4(u), round4(v));
    setFillStrokes((all) => [...all.slice(0, -1), { ...d.s, points: [...d.s.points] }]);
  };
  const fillUp = () => { fillStroke.current = null; };
  const painted = fillStrokes.some((s) => !s.erase);
  /** Takes a fill off the photo and puts its picture in Recently Deleted. */
  const dropFill = async (made: { id: string; file: string; photo: string }, from: PhotoEdits) => {
    const { images: _all, ...rest } = from;
    const left = (from.images ?? []).filter((p) => p.id !== made.id);
    photos.change(left.length > 0 ? { ...rest, images: left } : rest);
    if (photos.selected === made.id) photos.setSelected(null);
    const where = `${made.photo.split('/')[0]}/${made.file}`;
    forgetPlaced(where);
    await photos.deleteLayer(where);
    return left.length > 0 ? { ...rest, images: left } : rest;
  };
  const runFill = async (start: PhotoEdits) => {
    if (!img || !open || !painted || fillBusy) return;
    setFillBusy(true);
    setBusy('Filling…');
    try {
      const pic = render(img, FILL_MAX, start, false, await placedFor(start, albumName, photos.read));
      const w = pic.width, h = pic.height;
      const mask = brushMask(fillStrokes, w, h);
      const { clear, marked } = fillMasks(mask);
      const data = await photos.fill(pngOf(pic.getContext('2d')!.getImageData(0, 0, w, h).data, w, h), pngOf(clear, w, h), pngOf(marked, w, h), fillPrompt.trim());
      if (!data) return;
      const made = await loadImage(`data:image/png;base64,${data}`);
      const c = document.createElement('canvas');
      c.width = w; c.height = h;
      const ctx = c.getContext('2d', { willReadFrequently: true })!;
      ctx.imageSmoothingQuality = 'high';
      ctx.drawImage(made, 0, 0, w, h);
      const px = ctx.getImageData(0, 0, w, h);
      keepMasked(px.data, mask);
      const file = await photos.addLayer(fillFileName(open.path), pngOf(px.data, w, h));
      if (!file) return;
      const used = new Set([...start.adjustments.map((a) => a.id), ...(start.images ?? []).map((p) => p.id)]);
      const id = apartId('i', (start.images?.length ?? 0) + 1, used);
      const layer = fillLayer(id, file, fillPrompt);
      photos.change({ ...start, images: [...(start.images ?? []), layer] });
      photos.setSelected(layer.id);
      setFillMade({ id: layer.id, file, photo: open.path });
    } catch (e) {
      photos.setMessage(e instanceof Error ? e.message : 'The fill could not be made.');
    } finally {
      setFillBusy(false);
      setBusy('');
    }
  };
  const keepFill = () => { setFillMade(null); setFillStrokes([]); setFillPrompt(''); };
  const discardFill = async () => { if (fillMade) { const made = fillMade; setFillMade(null); await dropFill(made, edits); } };
  const anotherFill = async () => { if (!fillMade) return; const made = fillMade; setFillMade(null); await runFill(await dropFill(made, edits)); };
  return {
    filling, fillStrokes, setFillStrokes, fillPrompt, setFillPrompt, fillBusy, fillMade, fillCanvas, fillDown,
    fillMove, fillUp, painted, runFill, keepFill, discardFill, anotherFill,
  };
}

export type WithFill = WithAreas & ReturnType<typeof useFill>;
