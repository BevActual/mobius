/** Filling a selection by asking, filters, and turning a picture into a painting. */
import { useState, useRef, useEffect } from 'react';
import type { MenuEntry } from '../../../ui';
import { MAX_LAYERS, roomIn } from '../paint-doc';
import { clipTo } from '../paint-select';
import { type PaintingStyle, startPainting } from '../paint-by-hand';
import { type FilterKind, FILTERS, applyFilter, within } from '../paint-filter';
import { fillRegion, fillName } from '../paint-fill';
import { FILL_MAX } from '../../photo/photo-edit';
import { blankCanvas, composite, type PaintLayer } from '../usePaint';
import type { WithPointerTools } from './pointerTools';

export function useFillAndFilters(w: WithPointerTools) {
  const {
    paint, selRef, open, asKept, usable, layer, redraw, painting,
  } = w;
  // Generative fill: the selection filled by the Images model, as a new layer to keep, try again or discard.
  const [fillAsk, setFillAsk] = useState<string | null>(null);
  const [fillBusy, setFillBusy] = useState(false);
  const [fillMade, setFillMade] = useState<string | null>(null);
  const paintNow = useRef(paint);
  paintNow.current = paint;
  const runFill = async (prompt: string, replace?: string) => {
    const S = selRef.current;
    if (!S) { paint.setMessage('Select the part to fill first.'); return; }
    const api = window.mobius?.photos;
    if (!api?.fill) { paint.setMessage('Fill needs the Mobius app.'); return; }
    setFillBusy(true);
    try {
      const r = fillRegion(S.bounds, open.width, open.height, FILL_MAX);
      const pic = blankCanvas(r.sw, r.sh);
      const pg = pic.getContext('2d')!;
      pg.fillStyle = '#ffffff'; pg.fillRect(0, 0, r.sw, r.sh);
      pg.imageSmoothingQuality = 'high';
      pg.drawImage(asKept() ?? composite(paint.layers, open.width, open.height), r.x, r.y, r.w, r.h, 0, 0, r.sw, r.sh);
      const m = blankCanvas(r.sw, r.sh);
      const mg = m.getContext('2d', { willReadFrequently: true })!;
      mg.drawImage(S.mask, r.x, r.y, r.w, r.h, 0, 0, r.sw, r.sh);
      const sel = mg.getImageData(0, 0, r.sw, r.sh).data;
      // As Photo's Fill sends them: see-through where it may change, and that part white on black.
      const clear = new ImageData(r.sw, r.sh), marked = new ImageData(r.sw, r.sh);
      for (let i = 3; i < sel.length; i += 4) {
        const on = sel[i]! > 5;
        clear.data[i] = on ? 0 : 255;
        marked.data[i - 3] = marked.data[i - 2] = marked.data[i - 1] = on ? 255 : 0;
        marked.data[i] = 255;
      }
      const png = (d: ImageData) => { const c = blankCanvas(d.width, d.height); c.getContext('2d')!.putImageData(d, 0, 0); return c.toDataURL('image/png').replace(/^data:[^,]*,/, ''); };
      const made = await api.fill(pic.toDataURL('image/png').replace(/^data:[^,]*,/, ''), png(clear), png(marked), prompt.trim());
      if (!made.ok) { paintNow.current.setMessage(made.message); return; }
      const img = await new Promise<HTMLImageElement>((res, rej) => { const i = new Image(); i.onload = () => res(i); i.onerror = () => rej(new Error('The fill could not be read.')); i.src = `data:image/png;base64,${made.data}`; });
      const out = blankCanvas(open.width, open.height);
      const og = out.getContext('2d')!;
      og.imageSmoothingQuality = 'high';
      og.drawImage(img, r.x, r.y, r.w, r.h);
      og.globalCompositeOperation = 'destination-in';
      og.drawImage(S.mask, 0, 0);
      // The picture as it is now, not as it was when the fill was asked for.
      setFillMade(paintNow.current.addLayerFrom(out, fillName(prompt), 'Generative fill', replace, true));
    } catch (e) {
      paint.setMessage(e instanceof Error ? e.message : 'The fill could not be made.');
    } finally {
      setFillBusy(false);
    }
  };
  // Filters: blur, sharpen or noise on the marked layer (inside the selection), shown as the amount changes, kept on
  // Apply as one step.
  const [filt, setFilt] = useState<{ kind: FilterKind; amount: number; layer: PaintLayer; before: ImageData; inside: Uint8ClampedArray | null } | null>(null);
  const startFilter = (kind: FilterKind) => {
    if (!usable(layer) || !layer) return;
    if (layer.adjust || paint.editMask) { paint.setMessage('Filters work on a layer\'s own pixels: pick a picture layer.'); return; }
    const before = layer.canvas.getContext('2d', { willReadFrequently: true })!.getImageData(0, 0, open.width, open.height);
    const sel = selRef.current;
    const inside = sel ? sel.mask.getContext('2d', { willReadFrequently: true })!.getImageData(0, 0, open.width, open.height).data : null;
    setFilt({ kind, amount: FILTERS.find((f) => f.kind === kind)!.amount.start, layer, before, inside });
  };
  const filtered = (f: NonNullable<typeof filt>) => {
    const out = applyFilter(f.before.data, f.before.width, f.before.height, f.kind, f.amount);
    if (f.inside) within(f.before.data, out, f.inside);
    return new ImageData(out, f.before.width, f.before.height);
  };
  useEffect(() => {
    if (!filt) return undefined;
    const t = window.setTimeout(() => { filt.layer.canvas.getContext('2d')!.putImageData(filtered(filt), 0, 0); redraw(); }, 40);
    return () => window.clearTimeout(t);
  }, [filt]); // eslint-disable-line react-hooks/exhaustive-deps
  // Turn into a painting: the picture as it shows, painted again stroke by stroke over it, and kept as a layer of its own.
  const [repaint, setRepaint] = useState<{ style: PaintingStyle; detail: number; progress: number | null } | null>(null);
  const endRepaint = (keep: boolean) => {
    const P = painting.current;
    P?.stop();
    painting.current = null;
    if (keep && P && !paint.addLayerFrom(P.canvas, 'Painting', 'Turn into a painting', undefined, true, true)) paint.setMessage(`A picture has at most ${MAX_LAYERS} layers.`);
    setRepaint(null);
    redraw();
  };
  const endRepaintNow = useRef(endRepaint);
  endRepaintNow.current = endRepaint;
  const startRepaint = () => {
    const from = asKept();
    if (!repaint || !from) return;
    const canvas = blankCanvas(open.width, open.height), g = canvas.getContext('2d')!;
    const picture = from.getContext('2d', { willReadFrequently: true })!.getImageData(0, 0, open.width, open.height).data;
    const stop = startPainting(picture, open.width, open.height, { style: repaint.style, detail: repaint.detail }, {
      onPart: (at, pixels, progress) => {
        g.putImageData(new ImageData(pixels, at.w, at.h), at.x, at.y);
        if (selRef.current) clipTo(g, selRef.current, at);
        setRepaint((was) => (was ? { ...was, progress } : was));
        redraw();
      },
      onDone: () => endRepaintNow.current(true),
      onFail: (why) => { paint.setMessage(why.message); endRepaintNow.current(false); },
    });
    painting.current = { canvas, stop };
    setRepaint({ ...repaint, progress: 0 });
  };
  // Another picture opened, or Paint left: the painting stops with it.
  useEffect(() => () => { painting.current?.stop(); painting.current = null; }, [open.name]);
  const paintingRow: MenuEntry = { label: 'Turn into a painting…', disabled: !!filt || !!repaint || !roomIn(paint.layers), run: () => setRepaint({ style: 'oil', detail: 0.6, progress: null }) };
  const filterCmd = {
    cancel: () => { if (!filt) return; filt.layer.canvas.getContext('2d')!.putImageData(filt.before, 0, 0); setFilt(null); redraw(); },
    apply: () => {
      if (!filt) return;
      const after = filtered(filt);
      filt.layer.canvas.getContext('2d')!.putImageData(after, 0, 0);
      paint.recordPixels(filt.layer, 0, 0, filt.before, after, FILTERS.find((f) => f.kind === filt.kind)!.name);
      setFilt(null);
    },
  };
  const fillCmd = {
    keep: () => { setFillMade(null); setFillAsk(null); },
    discard: () => { if (fillMade) paint.deleteLayer(fillMade); setFillMade(null); },
    another: () => { void runFill(fillAsk ?? '', fillMade ?? undefined); },
  };
  return {
    fillAsk, setFillAsk, fillBusy, fillMade, setFillMade, runFill, filt, setFilt, startFilter, repaint, setRepaint,
    endRepaint, startRepaint, paintingRow, filterCmd, fillCmd,
  };
}

export type WithFillAndFilters = WithPointerTools & ReturnType<typeof useFillAndFilters>;
