/** Lifting the photo out, going to the next one, and the keys. */
import { usePhotoLift } from '../PhotoLift';
import { useRef, useCallback, useState, useEffect } from 'react';
import { photoName, stepTo, markKey } from '../photo-view';
import { albumTitle } from '../usePhotos';
import { onCommand } from '../../../common/basics/commands';
import { render, placedFor } from '../photo-file';
import { forgetThumb } from './grid';
import { copyKey, copyParts } from './copyAndExport';
import { typing } from './parts';
import type { WithPhotoChanges } from './photoChanges';

export function usePhotoKeys(w: WithPhotoChanges) {
  const {
    img, edits, albumName, photos, open, before, cropping, retouching, filling, painting, picking, comparing, setBusy,
    onEditInPaint, copyPhoto, copyNow, pasteNow, setPicking, tab, setTab, rotate, setPaint, setZoomed, setClip,
    setComparing,
  } = w;
  const drawNow = useRef<(max: number) => Promise<HTMLCanvasElement | null>>(async () => null);
  drawNow.current = async (max) => (img ? render(img, max, edits, false, await placedFor(edits, albumName, photos.read)) : null);
  const stampNow = useRef<() => string>(() => '');
  stampNow.current = () => JSON.stringify([open?.path, img?.src.length, edits]);
  const lift = usePhotoLift({
    photo: open?.path ?? null, stamp: useCallback(() => stampNow.current(), []), off: !img || before || cropping || retouching || filling || painting || picking || comparing,
    draw: useCallback((max: number) => drawNow.current(max), []), find: photos.findSubject, say: setBusy,
    onSave: async (png) => { const where = await photos.exportPicture(png, undefined, 'png'); if (where) setBusy(`Saved as ${where.split('/').pop()}`); },
    onCanvas: onEditInPaint && open ? async (pixels) => { await onEditInPaint(pixels, undefined, `${photoName(open.path)} subject`); } : undefined,
  });
  const [photoMenu, setPhotoMenu] = useState<{ x: number; y: number } | null>(null);

  // Stepping through the album, and back to its grid with the thumbnail brought up to date.
  const order = photos.photosIn(photos.album).map((p) => p.path);
  const backTo = albumTitle(photos.album);
  const at = open ? order.indexOf(open.path) : -1;
  // Editing a copy of a photo says so, as Lightroom marks a virtual copy.
  const copyNumber = open ? Number(/~(\d+)$/.exec(open.path)?.[1] ?? 0) : 0;
  const go = useCallback((step: number) => {
    const to = stepTo(order, open?.path ?? null, step);
    if (to && to !== open?.path) void photos.openPhoto(to);
  }, [order.join('|'), open?.path]); // eslint-disable-line react-hooks/exhaustive-deps
  const back = useCallback(() => {
    if (open) forgetThumb(open.path);
    photos.setBrowsing(true);
  }, [open?.path]); // eslint-disable-line react-hooks/exhaustive-deps

  // Keys, as in Photos: arrows step through the album, M holds the original, Escape goes back; undo is per photo.
  const keys = useRef<(e: KeyboardEvent, down: boolean) => void>(() => {});
  keys.current = (e, down) => {
    // Only from Photo's own page and panel, or from nowhere in particular: another place's Ctrl+C is its own.
    if (down && copyKey(e) && e.target instanceof Element && (e.target.closest('.photo-page') || e.target.querySelector('.photo-view'))) { e.preventDefault(); copyPhoto(); return; }
    if (typing(e.target) || e.altKey) return;
    if (!down) return;
    const mod = e.ctrlKey || e.metaKey;
    if (mod && e.key.toLowerCase() === 'z') { e.preventDefault(); if (e.shiftKey) photos.redo(); else photos.undo(); return; }
    if (mod && e.key.toLowerCase() === 'y') { e.preventDefault(); photos.redo(); return; }
    // Copy and paste edits, as Lightroom Classic's Copy Settings and Paste Settings.
    if (mod && e.shiftKey && e.key.toLowerCase() === 'c') { e.preventDefault(); copyNow(copyParts()); return; }
    if (mod && e.shiftKey && e.key.toLowerCase() === 'v') { e.preventDefault(); pasteNow(); return; }
    if (mod && e.key === "'") { e.preventDefault(); if (open) void photos.duplicatePhoto(open.path); return; }
    if (mod) return;
    if (e.key === 'm' || e.key === 'M') return;
    if (e.key === 'Escape' && picking) { e.preventDefault(); setPicking(false); return; }
    if (e.key === 'Escape') { e.preventDefault(); if (cropping || retouching || tab === 'fill' || tab === 'snapshots') setTab('adjust'); else back(); return; }
    if (cropping) {
      if ((e.key === 'r' || e.key === 'R') && !e.repeat) { e.preventDefault(); rotate(); }
      else if (e.key === 'Enter' && !(e.target instanceof HTMLButtonElement)) { e.preventDefault(); setTab('adjust'); }
      return;
    }
    // While painting, [ and ] make the brush smaller and bigger, as in Lightroom and Photoshop.
    if ((painting || filling) && (e.key === '[' || e.key === ']')) { e.preventDefault(); setPaint((p) => ({ ...p, size: Math.min(200, Math.max(2, Math.round(p.size * (e.key === ']' ? 1.25 : 0.8)))) })); return; }
    const marks = markKey(e.key);
    // A label's key again takes it off, as in Lightroom.
    if (marks && open) { e.preventDefault(); void photos.mark(open.path, marks.label && marks.label === edits.label ? { label: null } : marks); return; }
    if (e.key === 'ArrowLeft') { e.preventDefault(); go(-1); }
    else if (e.key === 'ArrowRight') { e.preventDefault(); go(1); }
    else if (e.key === 'z' || e.key === 'Z') setZoomed((z) => !z);
    else if ((e.key === 'j' || e.key === 'J') && !e.repeat) setClip((on) => !on);
    else if ((e.key === 'y' || e.key === 'Y') && !e.repeat) setComparing((on) => !on);
  };
  useEffect(() => {
    const down = (e: KeyboardEvent) => keys.current(e, true);
    const up = (e: KeyboardEvent) => keys.current(e, false);
    window.addEventListener('keydown', down);
    window.addEventListener('keyup', up);
    const stopUndo = onCommand('undo', () => photos.undo());
    const stopRedo = onCommand('redo', () => photos.redo());
    return () => { window.removeEventListener('keydown', down); window.removeEventListener('keyup', up); stopUndo(); stopRedo(); };
  }, []);
  return {
    lift, photoMenu, setPhotoMenu, order, backTo, at, copyNumber, go, back,
  };
}

export type WithPhotoKeys = WithPhotoChanges & ReturnType<typeof usePhotoKeys>;
