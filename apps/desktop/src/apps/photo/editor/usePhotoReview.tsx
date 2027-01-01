/** What Mobius changed, waiting to be kept or discarded, and the people and keywords found. */
import { useState, useEffect, useMemo } from 'react';
import { turnId, keptTurns, KEPT_EVENT, keepTurn } from '../../../review/ReviewStrip';
import { readBefore } from '../../../review/readBefore';
import { editsPathFor, type PhotoEdits, parseEdits, mergeFaces } from '../photo-edit';
import { keywordsIn } from '../photo-view';
import { useTurnFileChanged } from '../../../common/work/liveMarks';
import { render } from '../photo-file';
import { discardFiles } from '../../../review/discard-file';
import { toBase64 } from './parts';
import type { WithPhotoDrawing } from './usePhotoDrawing';

export function usePhotoReview(w: WithPhotoDrawing) {
  const {
    open, review, working, photos, img, edits,
  } = w;
 // eslint-disable-line react-hooks/exhaustive-deps

  // What the agent's last turn changed in these edits.
  const file = open ? `photos/${editsPathFor(open.path)}` : null;
  const [kept, setKept] = useState(false);
  const [was, setWas] = useState<PhotoEdits | null | undefined>(undefined);
  useEffect(() => {
    let live = true;
    const check = async () => {
      // While the turn runs, the last turn may still be one already kept: this one is not kept yet.
      if (!review || working) { setKept(false); return; }
      const last = await window.mobius.changes?.lastTurn(review.conversation).catch(() => null);
      const id = last && 'checkpoint' in last ? turnId(review.conversation, last.checkpoint) : null;
      if (live) setKept(id !== null && keptTurns('photo').includes(id));
    };
    void check();
    window.addEventListener(KEPT_EVENT, check);
    return () => { live = false; window.removeEventListener(KEPT_EVENT, check); };
  }, [review?.conversation, file, open?.base, working]); // eslint-disable-line react-hooks/exhaustive-deps
  // Each call of a running turn that changes these edits reads what they were before the turn again.
  const [asked, setAsked] = useState(0);
  useTurnFileChanged(review?.conversation ?? null, file, () => setAsked((n) => n + 1));
  useEffect(() => {
    if (!review || kept || !file) { setWas(undefined); return; }
    return readBefore(review.conversation, file, (text) => setWas(parseEdits(text)));
  }, [review?.conversation, kept, file, open?.base, asked]); // eslint-disable-line react-hooks/exhaustive-deps
  // Keywords on the library's photos, to suggest for this one.
  const libraryPeople = useMemo(() => keywordsIn(photos.albums.flatMap((a) => a.photos).map((p) => ({ keywords: p.people }))).sort((a, b) => b.count - a.count).map((k) => k.keyword), [photos.albums]);
  /** Looks for faces in the open photo as it came (at most 640 on its long side), keeping names where faces were named. */
  const findPeople = async () => {
    if (!img || !open) return;
    const s = Math.min(1, 640 / Math.max(img.naturalWidth, img.naturalHeight));
    const w = Math.max(1, Math.round(img.naturalWidth * s)), h = Math.max(1, Math.round(img.naturalHeight * s));
    const c = document.createElement('canvas');
    c.width = w; c.height = h;
    const ctx = c.getContext('2d');
    if (!ctx) return;
    ctx.drawImage(img, 0, 0, w, h);
    const rgba = ctx.getImageData(0, 0, w, h).data;
    const rgb = new Uint8Array(w * h * 3);
    for (let i = 0, j = 0; i < rgba.length; i += 4, j += 3) { rgb[j] = rgba[i]!; rgb[j + 1] = rgba[i + 1]!; rgb[j + 2] = rgba[i + 2]!; }
    const found = await photos.findFaces(toBase64(rgb), w, h);
    if (found) await photos.mark(open.path, { people: mergeFaces(edits.people ?? [], found) });
  };
  const libraryKeywords = useMemo(() => keywordsIn(photos.albums.flatMap((a) => a.photos)).sort((a, b) => b.count - a.count).map((k) => k.keyword), [photos.albums]);
  // The base layer's thumbnail: the photo as it came, which no edit changes.
  const baseThumb = useMemo(() => (img ? render(img, 48, null).toDataURL('image/jpeg', 0.8) : null), [img]);
  const changed = useMemo(() => {
    if (!was) return new Set<string>();
    const old = new Map(was.adjustments.map((a) => [a.id, JSON.stringify(a)]));
    const out = new Set(edits.adjustments.filter((a) => old.get(a.id) !== JSON.stringify(a)).map((a) => a.id));
    if (was.adjustments.some((a) => !edits.adjustments.some((b) => b.id === a.id))) out.add('(removed)');
    if (JSON.stringify(was.geometry ?? null) !== JSON.stringify(edits.geometry ?? null)) out.add('(crop)');
    if (JSON.stringify(was.retouch ?? null) !== JSON.stringify(edits.retouch ?? null)) out.add('(retouch)');
    const oldImages = new Map((was.images ?? []).map((p) => [p.id, JSON.stringify(p)]));
    for (const p of edits.images ?? []) if (oldImages.get(p.id) !== JSON.stringify(p)) out.add(p.id);
    if ((was.images ?? []).some((p) => !edits.images?.some((q) => q.id === p.id))) out.add('(removed)');
    return out;
  }, [was, edits]);
  const keep = async () => {
    if (!review) return;
    const last = await window.mobius.changes?.lastTurn(review.conversation).catch(() => null);
    const id = last && 'checkpoint' in last ? turnId(review.conversation, last.checkpoint) : null;
    if (id) keepTurn(id, 'photo');
    setKept(true);
  };
  const discard = async () => {
    if (!review || !file) return;
    await discardFiles(review.conversation, [file]);
    await photos.reload();
  };
  return {
    libraryPeople, findPeople, libraryKeywords, baseThumb, changed, keep, discard,
  };
}

export type WithPhotoReview = WithPhotoDrawing & ReturnType<typeof usePhotoReview>;
