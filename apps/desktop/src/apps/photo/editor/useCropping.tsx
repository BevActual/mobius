/** Cropping, and the slideshow, print and merge windows. */
import { useRef, type PointerEvent as ReactPointerEvent, type KeyboardEvent as ReactKeyboardEvent, useState, useEffect } from 'react';
import { type Geometry, turnedSize } from '../photo-edit';
import { type Handle, aspectRatio, type AspectId, fitAspect, dragCrop } from '../photo-view';
import { drawerFor, printKey, typing } from './parts';
import { slideKey } from './slideshow';
import type { WithPhotoKeys } from './usePhotoKeys';

export function useCropping(w: WithPhotoKeys) {
  const {
    img, geometry, aspect, setAspect, setGeometry, frame, photos, at, open, onEditInPaint, editInPaint,
  } = w;
 // eslint-disable-line react-hooks/exhaustive-deps

  // The crop box: dragged by its middle, sides and corners, kept to the aspect chosen.
  const drag = useRef<{ handle: Handle; x: number; y: number; start: Geometry['crop'] } | null>(null);
  const frameAspect = img ? (() => { const [w, h] = turnedSize(img.naturalWidth, img.naturalHeight, geometry.turns); return w / h; })() : 1;
  const ratio = aspectRatio(aspect, frameAspect);
  const chooseAspect = (id: AspectId) => {
    setAspect(id);
    const r = aspectRatio(id, frameAspect);
    if (r !== null) setGeometry({ ...geometry, crop: fitAspect(geometry.crop, r, frameAspect) });
  };
  const cropDown = (handle: Handle) => (e: ReactPointerEvent) => {
    if (e.button !== 0) return;
    e.preventDefault();
    e.stopPropagation();
    (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
    drag.current = { handle, x: e.clientX, y: e.clientY, start: geometry.crop };
  };
  const cropMove = (e: ReactPointerEvent) => {
    const d = drag.current;
    const box = frame.current?.getBoundingClientRect();
    if (!d || !box) return;
    const crop = dragCrop(d.start, d.handle, (e.clientX - d.x) / box.width, (e.clientY - d.y) / box.height, ratio === null ? null : ratio / frameAspect);
    setGeometry({ ...geometry, crop }, `crop:${d.x}:${d.y}`);
  };
  const cropUp = () => { drag.current = null; };
  const nudgeCrop = (e: ReactKeyboardEvent) => {
    const step = e.shiftKey ? 0.05 : 0.01;
    const d = e.key === 'ArrowLeft' ? [-step, 0] : e.key === 'ArrowRight' ? [step, 0] : e.key === 'ArrowUp' ? [0, -step] : e.key === 'ArrowDown' ? [0, step] : null;
    if (!d) return;
    e.preventDefault();
    setGeometry({ ...geometry, crop: dragCrop(geometry.crop, 'move', d[0]!, d[1]!, null) }, 'crop:keys');
  };

  // A slideshow of the album, from this photo.
  const [slides, setSlides] = useState<number | null>(null);
  const slideList = photos.photosIn(photos.album);
  // This photo printed, or merged with the shots of its bracket.
  const [printing, setPrinting] = useState(false);
  const [hdr, setHdr] = useState(false);
  const [pano, setPano] = useState(false);
  const draw = drawerFor(photos.read);
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (slides !== null || printing) return;
      if (slideKey(e) && at >= 0) { e.preventDefault(); e.stopPropagation(); setSlides(at); }
      else if (printKey(e) && open) { e.preventDefault(); e.stopPropagation(); setPrinting(true); }
      // Ctrl+E: Edit in Paint, Lightroom's key for Edit in Photoshop.
      else if ((e.ctrlKey || e.metaKey) && !e.shiftKey && !e.altKey && e.key.toLowerCase() === 'e' && !typing(e.target) && onEditInPaint) { e.preventDefault(); e.stopPropagation(); void editInPaint(); }
    };
    window.addEventListener('keydown', onKey, true);
    return () => window.removeEventListener('keydown', onKey, true);
  });
  return {
    chooseAspect, cropDown, cropMove, cropUp, nudgeCrop, slides, setSlides, slideList, printing, setPrinting, hdr,
    setHdr, pano, setPano, draw,
  };
}

export type WithCropping = WithPhotoKeys & ReturnType<typeof useCropping>;
