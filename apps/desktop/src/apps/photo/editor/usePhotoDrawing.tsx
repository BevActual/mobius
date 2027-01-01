/** Reading the photo and drawing it with its edits. */
import { useEffect } from 'react';
import { describePixels, clipping, channelHistogram, withFilter, FILTERS, withLook, FILTER_ID } from '../photo-edit';
import { loadImage, render } from '../photo-file';
import { PREVIEW_MAX } from './parts';
import type { WithPhotoState } from './usePhotoState';

export function usePhotoDrawing(w: WithPhotoState) {
  const {
    open, setImg, setZoomed, photos, img, shown, before, edits, cropping, placed, beforeCanvas, comparing, clipCanvas,
    clip, setClipped, setBins, tab, setTiles,
  } = w;
  // The picture, read once per photo.
  useEffect(() => {
    if (!open) { setImg(null); return; }
    let live = true;
    setZoomed(false);
    loadImage(open.dataUrl).then((i) => {
      if (!live) return;
      setImg(i);
      const small = render(i, 400, null);
      const ctx = small.getContext('2d')!;
      photos.setDescribed(describePixels(ctx.getImageData(0, 0, small.width, small.height).data, i.naturalWidth, i.naturalHeight).replace(/^\d+ × \d+/, `${i.naturalWidth} × ${i.naturalHeight}`));
    }, (e: Error) => photos.setMessage(e.message));
    return () => { live = false; };
  }, [open?.dataUrl]); // eslint-disable-line react-hooks/exhaustive-deps

  // Redrawn as the edits change, at most once a frame; while cropping, the whole picture shows with the box over it.
  useEffect(() => {
    if (!img || !shown.current) return;
    const id = requestAnimationFrame(() => {
      const c = render(img, PREVIEW_MAX, before ? null : edits, cropping, placed);
      const target = shown.current;
      if (!target) return;
      target.width = c.width;
      target.height = c.height;
      target.getContext('2d')!.drawImage(c, 0, 0);
      // The before side: the same crop, turn and spots, with no adjustments or placed pictures.
      const was = beforeCanvas.current;
      if (was && comparing && !before && !cropping) {
        const b = render(img, PREVIEW_MAX, { ...edits, adjustments: [], images: [] }, false);
        was.width = b.width; was.height = b.height;
        was.getContext('2d')!.drawImage(b, 0, 0);
      }
      // Clipping warnings: what is blown to white or crushed to black, shown over the picture.
      const over = clipCanvas.current;
      if (over && clip && !cropping) {
        const found = clipping(c.getContext('2d')!.getImageData(0, 0, c.width, c.height).data, c.width, c.height);
        over.width = c.width; over.height = c.height;
        const octx = over.getContext('2d')!;
        const out = octx.createImageData(c.width, c.height);
        out.data.set(found.overlay);
        octx.putImageData(out, 0, 0);
        setClipped({ high: found.high, low: found.low });
      }
      if (!cropping) {
        const small = document.createElement('canvas');
        const k = Math.min(1, 200 / Math.max(c.width, c.height));
        small.width = Math.max(1, Math.round(c.width * k)); small.height = Math.max(1, Math.round(c.height * k));
        const sctx = small.getContext('2d', { willReadFrequently: true })!;
        sctx.drawImage(c, 0, 0, small.width, small.height);
        setBins(channelHistogram(sctx.getImageData(0, 0, small.width, small.height).data));
      }
    });
    return () => cancelAnimationFrame(id);
  }, [img, edits, before, cropping, placed, clip, comparing]); // eslint-disable-line react-hooks/exhaustive-deps

  // The filters, each shown on a small copy of the photo as it is now.
  useEffect(() => {
    if (tab !== 'filters' || !img) return;
    const id = window.setTimeout(() => {
      const out: Record<string, string> = { original: render(img, 150, withFilter(edits, null)).toDataURL('image/jpeg', 0.8) };
      for (const f of FILTERS) out[f.id] = render(img, 150, withFilter(edits, f.id)).toDataURL('image/jpeg', 0.8);
      for (const l of photos.looks) out[`look:${l.file}`] = render(img, 150, withLook(edits, l)).toDataURL('image/jpeg', 0.8);
      setTiles(out);
    }, 60);
    return () => window.clearTimeout(id);
  }, [tab, img, photos.looks, edits.geometry, edits.adjustments.filter((a) => a.id !== FILTER_ID).map((a) => JSON.stringify(a)).join()]);
  return {

  };
}

export type WithPhotoDrawing = WithPhotoState & ReturnType<typeof usePhotoDrawing>;
