/** Pictures laid on the photo: adding, moving and sizing them. */
import { useRef, type PointerEvent as ReactPointerEvent, type KeyboardEvent as ReactKeyboardEvent } from 'react';
import { type Placed, placeableFile, MAX_IMAGES, newPlaced, turnedSize, placedSize, type Adjustment } from '../photo-edit';
import { apartId } from '../../../common/basics/apart-id';
import type { WithPhotoReview } from './usePhotoReview';

export function placedPictures(w: WithPhotoReview) {
  const {
    edits, photos, albumName, open, img, geometry, placed, frame,
  } = w;
  const sel = edits.adjustments.find((a) => a.id === photos.selected) ?? null;
  // Pictures placed over the photo: the one picked, changed the way adjustments are.
  const images = edits.images ?? [];
  const pick = images.find((p) => p.id === photos.selected) ?? null;
  const setPicked = (tag: string, fn: (p: Placed) => void) => {
    if (!pick) return;
    const next = structuredClone(edits);
    const p = next.images?.find((x) => x.id === pick.id);
    if (p) fn(p);
    photos.change(next, `${tag}:${pick.id}`);
  };
  const addPicture = (file: string) => {
    if (!placeableFile(file) || images.length >= MAX_IMAGES) return;
    const used = new Set([...edits.adjustments.map((a) => a.id), ...images.map((p) => p.id)]);
    const id = apartId('i', images.length + 1, used);
    const p = newPlaced(id, file);
    photos.change({ ...edits, images: [...images, p] });
    photos.setSelected(p.id);
  };
  const removePicture = (id: string) => {
    const { images: _all, ...rest } = edits;
    const left = images.filter((p) => p.id !== id);
    photos.change(left.length > 0 ? { ...rest, images: left } : rest);
    if (photos.selected === id) photos.setSelected(left[left.length - 1]?.id ?? null);
  };
  // The other pictures in the album, which can be placed over this one.
  const others = (photos.albums.find((a) => a.name === albumName)?.photos ?? []).filter((p) => p.path !== open?.path && !p.copy && placeableFile(p.name));
  // Where the picked picture sits on the photo as shown, as shares of its width and height.
  const pictureAspect = img ? (() => { const [fw, fh] = turnedSize(img.naturalWidth, img.naturalHeight, geometry.turns); return (fw * geometry.crop.w) / (fh * geometry.crop.h); })() : 1;
  const pickBox = pick ? (() => {
    const pic = placed.get(pick.file);
    const [w, h] = placedSize(pick, 1, 1 / pictureAspect, pic?.naturalWidth ?? 1, pic?.naturalHeight ?? 1);
    return { w, h: h * pictureAspect };
  })() : null;
  const moving = useRef<{ how: 'move' | 'size'; x: number; y: number; start: Placed; w: number; h: number } | null>(null);
  const placeDown = (how: 'move' | 'size') => (e: ReactPointerEvent) => {
    if (e.button !== 0 || !pick) return;
    e.preventDefault();
    e.stopPropagation();
    (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
    const box = frame.current?.getBoundingClientRect();
    moving.current = { how, x: e.clientX, y: e.clientY, start: { ...pick }, w: box?.width ?? 1, h: box?.height ?? 1 };
  };
  const placeMove = (e: ReactPointerEvent) => {
    const m = moving.current;
    if (!m) return;
    const dx = (e.clientX - m.x) / m.w, dy = (e.clientY - m.y) / m.h;
    const r4 = (n: number) => Math.round(n * 10000) / 10000;
    if (m.how === 'move') setPicked(`place:${m.x}:${m.y}`, (p) => { p.x = r4(Math.min(2, Math.max(-1, m.start.x + dx))); p.y = r4(Math.min(2, Math.max(-1, m.start.y + dy))); });
    else setPicked(`size:${m.x}:${m.y}`, (p) => { p.w = r4(Math.min(4, Math.max(0.01, m.start.w + dx * 2))); });
  };
  const placeUp = () => { moving.current = null; };
  const nudgePicture = (e: ReactKeyboardEvent) => {
    const step = e.shiftKey ? 0.05 : 0.01;
    const d = e.key === 'ArrowLeft' ? [-step, 0] : e.key === 'ArrowRight' ? [step, 0] : e.key === 'ArrowUp' ? [0, -step] : e.key === 'ArrowDown' ? [0, step] : null;
    if (e.key === 'Delete' || e.key === 'Backspace') { e.preventDefault(); e.stopPropagation(); if (pick) removePicture(pick.id); return; }
    if (!d) return;
    e.preventDefault();
    e.stopPropagation();
    setPicked('place:keys', (p) => { p.x = Math.round((p.x + d[0]!) * 1000) / 1000; p.y = Math.round((p.y + d[1]!) * 1000) / 1000; });
  };
  const set = (tag: string, fn: (a: Adjustment) => void) => {
    if (!sel) return;
    const next = structuredClone(edits);
    const a = next.adjustments.find((x) => x.id === sel.id);
    if (a) fn(a);
    photos.change(next, `${tag}:${sel.id}`);
  };
  return {
    sel, images, pick, setPicked, addPicture, removePicture, others, pickBox, placeDown, placeMove, placeUp,
    nudgePicture, set,
  };
}

export type WithPlacedPictures = WithPhotoReview & ReturnType<typeof placedPictures>;
