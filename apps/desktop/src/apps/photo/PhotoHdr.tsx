import { useEffect, useMemo, useRef, useState } from 'react';
import { Button, Checkbox, Dialog } from '../../ui';
import { HDR_MAX, MAX_SHOTS, MIN_SHOTS, bracketAround, fromRgba, hdrName, mergeHdr, toRgba, type Rgb } from './photo-hdr';
import type { PhotosState } from './usePhotos';

/** Pixels on the preview's longer side. */
const PREVIEW_MAX = 520;
/** How many photos around the one picked the sheet offers. */
const OFFERED_BEFORE = 4;
const OFFERED_AFTER = 8;

const loadImage = (src: string) => new Promise<HTMLImageElement>((resolve, reject) => {
  const i = new Image();
  i.onload = () => resolve(i);
  i.onerror = () => reject(new Error('This picture could not be opened.'));
  i.src = src;
});

/** A shot's pixels, its longer side at most `max`, or made `size` so the shots line up pixel for pixel. */
async function pixelsOf(read: PhotosState['read'], path: string, max: number, size?: { w: number; h: number }): Promise<Rgb | null> {
  const file = await read(path)?.catch(() => null);
  if (!file || !('dataUrl' in file)) return null;
  const img = await loadImage(file.dataUrl).catch(() => null);
  if (!img) return null;
  const s = Math.min(1, max / Math.max(img.naturalWidth, img.naturalHeight));
  const w = size?.w ?? Math.max(1, Math.round(img.naturalWidth * s)), h = size?.h ?? Math.max(1, Math.round(img.naturalHeight * s));
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  const g = c.getContext('2d', { willReadFrequently: true });
  if (!g) return null;
  g.drawImage(img, 0, 0, w, h);
  return fromRgba(g.getImageData(0, 0, w, h).data, w, h);
}

/** The shots fused off the page's thread where a worker can run, else here. */
let worker: Worker | null | undefined;
let asked = 0;
function merge(shots: Rgb[], align: boolean): Promise<{ picture: Rgb; shifts: { dx: number; dy: number }[] }> {
  if (worker === undefined) {
    try { worker = new Worker(new URL('./photo-hdr.worker.ts', import.meta.url), { type: 'module' }); } catch { worker = null; }
  }
  const w = worker;
  if (!w) return Promise.resolve(mergeHdr(shots, align));
  const id = ++asked;
  return new Promise((resolve, reject) => {
    const done = (e: MessageEvent<{ id: number; picture: Rgb; shifts: { dx: number; dy: number }[] }>) => {
      if (e.data.id !== id) return;
      w.removeEventListener('message', done);
      w.removeEventListener('error', failed);
      resolve(e.data);
    };
    const failed = () => {
      w.removeEventListener('message', done);
      w.removeEventListener('error', failed);
      // A worker that cannot start (or broke) is not asked again.
      worker = null;
      try { resolve(mergeHdr(shots, align)); } catch (err) { reject(err as Error); }
    };
    w.addEventListener('message', done);
    w.addEventListener('error', failed);
    w.postMessage({ id, shots, align });
  });
}

const toUrl = (p: Rgb, type = 'image/jpeg'): string => {
  const c = document.createElement('canvas');
  c.width = p.w;
  c.height = p.h;
  c.getContext('2d')?.putImageData(new ImageData(toRgba(p), p.w, p.h), 0, 0);
  return c.toDataURL(type, 0.9);
};

/**
 * Merge to HDR (Lightroom's Photo Merge > HDR): the bracketed shots around a photo, those taken within a few seconds
 * of it picked to start with, fused into one picture that keeps detail from the darkest shadows to the brightest sky.
 * The preview follows the shots chosen; Merge saves the result as a new photo in the album, beside them.
 */
export function HdrSheet({ photos, list, at, onClose }: { photos: PhotosState; list: readonly { path: string; name: string; taken?: string }[]; at: number; onClose: () => void }) {
  const offered = useMemo(() => list.slice(Math.max(0, at - OFFERED_BEFORE), at + OFFERED_AFTER + 1), [list, at]);
  const [chosen, setChosen] = useState<readonly string[]>(() => bracketAround(list, at).map((p) => p.path));
  const [align, setAlign] = useState(true);
  // Small pictures of the shots offered, for their tiles and the preview.
  const [small, setSmall] = useState<ReadonlyMap<string, Rgb | null>>(new Map());
  const read = useRef(photos.read);
  read.current = photos.read;
  useEffect(() => {
    let live = true;
    void (async () => {
      for (const p of offered) {
        const got = await pixelsOf(read.current, p.path, PREVIEW_MAX);
        if (!live) return;
        setSmall((m) => new Map(m).set(p.path, got));
      }
    })();
    return () => { live = false; };
  }, [offered]);
  const tiles = useMemo(() => new Map([...small].map(([k, v]) => [k, v ? toUrl(v) : null])), [small]);
  const inOrder = offered.filter((p) => chosen.includes(p.path));
  const enough = inOrder.length >= MIN_SHOTS;
  const ready = inOrder.every((p) => small.get(p.path));

  // The preview, merged again a moment after the shots chosen change.
  const [preview, setPreview] = useState<string | null>(null);
  const [working, setWorking] = useState<string | null>(null);
  const key = `${inOrder.map((p) => p.path).join('|')}|${align}`;
  useEffect(() => {
    if (!enough || !ready) { setPreview(null); return undefined; }
    let live = true;
    const t = window.setTimeout(() => {
      const first = small.get(inOrder[0]!.path)!;
      // Shots of another size are drawn at the first's, as a camera's bracket always is.
      const shots = inOrder.map((p) => small.get(p.path)!).filter((s) => s.w === first.w && s.h === first.h);
      void merge(shots.map((s) => ({ ...s, data: s.data.slice() })), align).then((r) => { if (live) setPreview(toUrl(r.picture)); });
    }, 120);
    return () => { live = false; window.clearTimeout(t); };
  }, [key, ready]); // eslint-disable-line react-hooks/exhaustive-deps

  const toggle = (path: string) => setChosen((c) => (c.includes(path) ? c.filter((p) => p !== path) : c.length >= MAX_SHOTS ? c : [...c, path]));
  const mergeAll = async () => {
    setWorking('Reading the shots…');
    const first = await pixelsOf(photos.read, inOrder[0]!.path, HDR_MAX);
    if (!first) { setWorking(null); photos.setMessage('The first shot could not be read.'); return; }
    const shots = [first];
    for (const p of inOrder.slice(1)) {
      const got = await pixelsOf(photos.read, p.path, HDR_MAX, first);
      if (got) shots.push(got);
    }
    setWorking(`Merging ${shots.length} shots…`);
    const { picture } = await merge(shots, align);
    setWorking('Saving…');
    const blob = await new Promise<Blob | null>((resolve) => {
      const c = document.createElement('canvas');
      c.width = picture.w;
      c.height = picture.h;
      c.getContext('2d')?.putImageData(new ImageData(toRgba(picture), picture.w, picture.h), 0, 0);
      c.toBlob(resolve, 'image/png');
    });
    if (!blob) { setWorking(null); return; }
    const album = inOrder[0]!.path.split('/')[0] ?? '';
    onClose();
    await photos.addFiles(album, [new File([blob], hdrName(inOrder[0]!.path), { type: 'image/png' })]);
  };

  return (
    <Dialog open onOpenChange={(o) => { if (!o && !working) onClose(); }} title="Merge to HDR" wide className="photo-hdr-sheet"
      description="Bracketed shots of one scene, fused so the shadows and the sky both keep their detail."
      actions={<>
        <span className="photo-print-count" aria-live="polite">{working ?? (enough ? `${inOrder.length} shots` : `Choose at least ${MIN_SHOTS} shots`)}</span>
        <Button onClick={onClose} disabled={!!working}>Cancel</Button>
        <Button kind="primary" disabled={!!working || !enough || !ready} onClick={() => void mergeAll()}>Merge</Button>
      </>}>
      <div className="photo-hdr-body">
        <div className="photo-hdr-side">
          <ul className="photo-hdr-shots" aria-label="Shots">
            {offered.map((p) => {
              const on = chosen.includes(p.path);
              return (
                <li key={p.path}>
                  <button type="button" role="checkbox" aria-checked={on} aria-label={p.name} className="photo-hdr-shot" data-on={on || undefined} onClick={() => toggle(p.path)}>
                    {tiles.get(p.path) ? <img alt="" src={tiles.get(p.path)!} /> : <span className="photo-hdr-wait" />}
                  </button>
                </li>
              );
            })}
          </ul>
          <Checkbox label="Auto align" checked={align} onChange={setAlign} />
        </div>
        <div className="photo-hdr-preview">
          {preview ? <img src={preview} alt="The merged picture" /> : <p>{enough ? 'Merging…' : 'Pick the shots of the bracket.'}</p>}
        </div>
      </div>
    </Dialog>
  );
}
