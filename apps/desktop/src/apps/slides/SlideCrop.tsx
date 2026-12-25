import { useEffect, useRef, useState, type KeyboardEvent, type PointerEvent } from 'react';
import { GRIPS, SIDE_NAMES, dragCrop, fitted, keptOf, pictureCrop, tenth, wholeAround, type Frame, type PictureCrop } from '../../common/media/picture-crop';
import type { Box } from './slides-format';
import '../../common/pages/picture-grips.css';

const NONE: PictureCrop = [0, 0, 0, 0];
const hundredth = (n: number) => Math.round(n * 100) / 100;

/** A picture box with this crop, its frame round the part that is kept. */
function croppedTo(box: Box, whole: Frame, crop: PictureCrop): Box {
  const { crop: _, ...rest } = box;
  const { x, y, w, h } = keptOf(whole, crop);
  const cut = pictureCrop(crop);
  return { ...rest, x: hundredth(x), y: hundredth(y), w: hundredth(w), h: hundredth(h), ...(cut ? { crop: cut } : {}) };
}
/** The box showing all of its picture again, at the size its part had. */
export const uncropped = (box: Box): Box => (box.crop ? croppedTo(box, wholeAround(box, box.crop), NONE) : box);

/**
 * Cropping a picture box: the whole picture stays where it is, faint where it is cut away, and the box becomes the part
 * kept. A side or corner is dragged, or moved with the arrows (Shift by 5); each is kept as it is let go. Enter or a
 * press elsewhere is done, and Esc puts back what was there.
 */
export function SlideCrop({ box, src, onChange, onDone }: { box: Box; src: string; onChange: (box: Box, tag?: string) => void; onDone: () => void }) {
  const [was] = useState(box);
  const [whole, setWhole] = useState<Frame | null>(null);
  const [draft, setDraft] = useState<PictureCrop | null>(null);
  const root = useRef<HTMLDivElement>(null);
  const drag = useRef<{ grip: string; x: number; y: number; from: PictureCrop } | null>(null);
  const crop = draft ?? box.crop ?? NONE;
  const done = useRef(onDone);
  done.current = onDone;

  useEffect(() => {
    if (!whole) return undefined;
    root.current?.querySelector<HTMLElement>('[role="slider"]')?.focus({ preventScroll: true });
    // The bar's own Crop button ends it itself.
    const outside = (e: globalThis.PointerEvent) => {
      const at = e.target as Element | null;
      if (!root.current?.contains(at) && !at?.closest('[role="toolbar"], [role="menu"]')) done.current();
    };
    document.addEventListener('pointerdown', outside, true);
    return () => document.removeEventListener('pointerdown', outside, true);
  }, [whole]);

  const loaded = (img: HTMLImageElement) => {
    const [l, t, r, b] = box.crop ?? NONE;
    // The slide is 16:9: the picture's shape in percent of its width and its height.
    const aspect = ((img.naturalWidth || 1) * (100 - l - r) * 9) / ((img.naturalHeight || 1) * (100 - t - b) * 16);
    setWhole(wholeAround(fitted(box, aspect), box.crop ?? NONE));
  };
  const keep = (next: PictureCrop, tag?: string) => { if (whole) onChange(croppedTo(box, whole, next), tag); };

  const down = (e: PointerEvent<HTMLElement>) => {
    const grip = (e.target as HTMLElement).closest<HTMLElement>('[data-grip]');
    e.stopPropagation();
    if (!grip || e.button !== 0) return;
    e.preventDefault();
    if (grip.tabIndex === 0) grip.focus({ preventScroll: true });
    e.currentTarget.setPointerCapture(e.pointerId);
    drag.current = { grip: grip.dataset.grip!, x: e.clientX, y: e.clientY, from: crop };
  };
  const move = (e: PointerEvent<HTMLElement>) => {
    const d = drag.current;
    if (!d) return;
    const r = e.currentTarget.getBoundingClientRect();
    setDraft(dragCrop(d.from, d.grip, ((e.clientX - d.x) / r.width) * 100, ((e.clientY - d.y) / r.height) * 100));
  };
  const up = () => { drag.current = null; if (draft) keep(draft); setDraft(null); };
  const key = (e: KeyboardEvent<HTMLElement>) => {
    // Undo and redo are the deck's.
    if (e.ctrlKey || e.metaKey) return;
    e.stopPropagation();
    if (e.key === 'Enter' || e.key === 'Escape') { e.preventDefault(); if (e.key === 'Escape' && box !== was) onChange(was); onDone(); return; }
    const grip = (e.target as HTMLElement).dataset.grip;
    const by = ({ ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] } as Record<string, [number, number]>)[e.key];
    if (!grip || !by) return;
    e.preventDefault();
    const step = e.shiftKey ? 5 : 1;
    keep(dragCrop(crop, grip, by[0] * step, by[1] * step), 'crop');
  };

  const at = whole ?? box, [l, t, r, b] = crop;
  const cut: Record<string, number> = { n: t, e: r, s: b, w: l };
  return (
    <div ref={root} className="slide-crop" data-cropping role="group" aria-label="Crop picture" style={{ left: `${at.x}%`, top: `${at.y}%`, width: `${at.w}%`, height: `${at.h}%`, visibility: whole ? undefined : 'hidden' }}
      onPointerDown={down} onPointerMove={move} onPointerUp={up} onPointerCancel={() => { drag.current = null; setDraft(null); }} onKeyDown={key} onDoubleClick={(e) => { e.stopPropagation(); onDone(); }}>
      <img data-whole src={src} alt="" draggable={false} onLoad={(e) => loaded(e.currentTarget)} />
      <img src={src} alt="" draggable={false} style={{ clipPath: `inset(${t}% ${r}% ${b}% ${l}%)` }} />
      <div className="picture-grips">
        <div className="picture-keep" data-grip="move" style={{ inset: `${t}% ${r}% ${b}% ${l}%` }}>
          {GRIPS.map((g) => (g.length === 1
            ? <span key={g} data-grip={g} tabIndex={0} role="slider" aria-label={`Crop from the ${SIDE_NAMES[g]}`} aria-valuemin={0} aria-valuemax={95} aria-valuenow={tenth(cut[g]!)} aria-valuetext={`${tenth(cut[g]!)}% cut away`} />
            : <span key={g} data-grip={g} aria-hidden="true" />))}
        </div>
      </div>
    </div>
  );
}
