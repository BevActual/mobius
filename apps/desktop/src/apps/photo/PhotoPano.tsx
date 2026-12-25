import { useEffect, useMemo, useRef, useState } from 'react';
import { Button, Checkbox, Dialog } from '../../ui';
import { fromRgba, type Rgb } from './photo-hdr';
import { MAX_PANO, MIN_PANO, PANO_SHOT_MAX, coveredBox, panoBytes, panoName, stitch, type Panorama, type Projection } from './photo-pano';
import type { PhotosState } from './usePhotos';

/** Pixels on each shot's longer side for the preview. */
const PREVIEW_MAX = 420;
const OFFERED_BEFORE = 4;
const OFFERED_AFTER = 10;
/** Shots taken within this many seconds of the one before are taken for one sweep. */
const SWEEP_SECONDS = 60;

const loadImage = (src: string) => new Promise<HTMLImageElement>((resolve, reject) => {
  const i = new Image();
  i.onload = () => resolve(i);
  i.onerror = () => reject(new Error('This picture could not be opened.'));
  i.src = src;
});

async function pixelsOf(read: PhotosState['read'], path: string, max: number): Promise<Rgb | null> {
  const file = await read(path)?.catch(() => null);
  if (!file || !('dataUrl' in file)) return null;
  const img = await loadImage(file.dataUrl).catch(() => null);
  if (!img) return null;
  const s = Math.min(1, max / Math.max(img.naturalWidth, img.naturalHeight));
  const w = Math.max(1, Math.round(img.naturalWidth * s)), h = Math.max(1, Math.round(img.naturalHeight * s));
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  const g = c.getContext('2d', { willReadFrequently: true });
  if (!g) return null;
  g.drawImage(img, 0, 0, w, h);
  return fromRgba(g.getImageData(0, 0, w, h).data, w, h);
}

/** The sweep a photo is in: it and the photos taken one after another within a minute of each other (or the next two). */
export function sweepAround<T extends { path: string; taken?: string }>(list: readonly T[], at: number): T[] {
  const time = (p: T) => (p.taken ? Date.parse(p.taken) : NaN);
  if (!list[at]) return [];
  if (!Number.isFinite(time(list[at]!))) return list.slice(at, at + 3);
  let from = at, to = at;
  while (from > 0 && Math.abs(time(list[from - 1]!) - time(list[from]!)) <= SWEEP_SECONDS * 1000) from--;
  while (to < list.length - 1 && Math.abs(time(list[to + 1]!) - time(list[to]!)) <= SWEEP_SECONDS * 1000) to++;
  const run = list.slice(from, to + 1);
  return run.length >= MIN_PANO ? run.slice(0, MAX_PANO) : list.slice(at, at + 3);
}

type Result = { pano: Panorama; box: { x: number; y: number; w: number; h: number } };
let worker: Worker | null | undefined;
let asked = 0;
/** Joined off the page's thread where a worker can run, else here. */
function join(shots: Rgb[], projection: Projection): Promise<Result> {
  const here = (): Result => { const pano = stitch(shots, projection); return { pano, box: coveredBox(pano) }; };
  if (worker === undefined) {
    try { worker = new Worker(new URL('./photo-pano.worker.ts', import.meta.url), { type: 'module' }); } catch { worker = null; }
  }
  const w = worker;
  if (!w) return Promise.resolve().then(here);
  const id = ++asked;
  return new Promise((resolve, reject) => {
    const off = () => { w.removeEventListener('message', done); w.removeEventListener('error', failed); };
    const done = (e: MessageEvent<{ id: number; pano?: Panorama; box?: Result['box']; error?: string }>) => {
      if (e.data.id !== id) return;
      off();
      if (e.data.error) reject(new Error(e.data.error)); else resolve({ pano: e.data.pano!, box: e.data.box! });
    };
    const failed = () => { off(); worker = null; try { resolve(here()); } catch (err) { reject(err as Error); } };
    w.addEventListener('message', done);
    w.addEventListener('error', failed);
    w.postMessage({ id, shots, projection });
  });
}

const toUrl = (r: Result, crop: boolean): string => {
  const box = crop ? r.box : { x: 0, y: 0, w: r.pano.w, h: r.pano.h };
  const c = document.createElement('canvas');
  c.width = box.w;
  c.height = box.h;
  c.getContext('2d')?.putImageData(new ImageData(panoBytes(r.pano, box), box.w, box.h), 0, 0);
  return c.toDataURL('image/png');
};

/**
 * Merge to panorama (Lightroom's Photo Merge > Panorama): overlapping shots of a wide view, those taken in one sweep
 * around a photo picked to start with, joined left to right into one picture. Cylindrical suits a wide turn;
 * Perspective keeps every straight line straight. Auto crop trims the uneven edges. Merge saves it beside them.
 */
export function PanoSheet({ photos, list, at, onClose }: { photos: PhotosState; list: readonly { path: string; name: string; taken?: string }[]; at: number; onClose: () => void }) {
  const offered = useMemo(() => list.slice(Math.max(0, at - OFFERED_BEFORE), at + OFFERED_AFTER + 1), [list, at]);
  const [chosen, setChosen] = useState<readonly string[]>(() => sweepAround(list, at).map((p) => p.path));
  const [projection, setProjection] = useState<Projection>('cylindrical');
  const [crop, setCrop] = useState(true);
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
  const tiles = useMemo(() => new Map([...small].map(([k, v]) => {
    if (!v) return [k, null] as const;
    const c = document.createElement('canvas');
    c.width = v.w;
    c.height = v.h;
    const bytes = new Uint8ClampedArray(v.w * v.h * 4);
    for (let i = 0; i < v.w * v.h; i++) { bytes[i * 4] = v.data[i * 3]! * 255; bytes[i * 4 + 1] = v.data[i * 3 + 1]! * 255; bytes[i * 4 + 2] = v.data[i * 3 + 2]! * 255; bytes[i * 4 + 3] = 255; }
    c.getContext('2d')?.putImageData(new ImageData(bytes, v.w, v.h), 0, 0);
    return [k, c.toDataURL('image/jpeg', 0.8)] as const;
  })), [small]);
  const inOrder = offered.filter((p) => chosen.includes(p.path));
  const enough = inOrder.length >= MIN_PANO;
  const ready = inOrder.every((p) => small.get(p.path));

  const [preview, setPreview] = useState<Result | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const [working, setWorking] = useState<string | null>(null);
  const key = `${inOrder.map((p) => p.path).join('|')}|${projection}`;
  useEffect(() => {
    setPreview(null);
    setProblem(null);
    if (!enough || !ready) return undefined;
    let live = true;
    const t = window.setTimeout(() => {
      const shots = inOrder.map((p) => small.get(p.path)!).map((s) => ({ ...s, data: s.data.slice() }));
      join(shots, projection).then((r) => { if (live) setPreview(r); }, (err: Error) => { if (live) setProblem(err.message); });
    }, 150);
    return () => { live = false; window.clearTimeout(t); };
  }, [key, ready]); // eslint-disable-line react-hooks/exhaustive-deps
  const shown = useMemo(() => (preview ? toUrl(preview, crop) : null), [preview, crop]);

  const toggle = (path: string) => setChosen((c) => (c.includes(path) ? c.filter((p) => p !== path) : c.length >= MAX_PANO ? c : [...c, path]));
  const mergeAll = async () => {
    setWorking('Reading the shots…');
    const shots: Rgb[] = [];
    for (const p of inOrder) {
      const got = await pixelsOf(photos.read, p.path, PANO_SHOT_MAX);
      if (got) shots.push(got);
    }
    setWorking(`Joining ${shots.length} shots…`);
    let result: Result;
    try { result = await join(shots, projection); } catch (err) { setWorking(null); setProblem((err as Error).message); return; }
    setWorking('Saving…');
    const box = crop ? result.box : { x: 0, y: 0, w: result.pano.w, h: result.pano.h };
    const blob = await new Promise<Blob | null>((resolve) => {
      const c = document.createElement('canvas');
      c.width = box.w;
      c.height = box.h;
      c.getContext('2d')?.putImageData(new ImageData(panoBytes(result.pano, box), box.w, box.h), 0, 0);
      c.toBlob(resolve, 'image/png');
    });
    if (!blob) { setWorking(null); return; }
    const album = inOrder[0]!.path.split('/')[0] ?? '';
    onClose();
    await photos.addFiles(album, [new File([blob], panoName(inOrder[0]!.path), { type: 'image/png' })]);
  };

  return (
    <Dialog open onOpenChange={(o) => { if (!o && !working) onClose(); }} title="Merge to panorama" wide className="photo-hdr-sheet photo-pano-sheet"
      description="Overlapping shots of a wide view, taken turning in one place, joined left to right into one picture."
      actions={<>
        <span className="photo-print-count" aria-live="polite">{working ?? (enough ? `${inOrder.length} shots` : `Choose at least ${MIN_PANO} shots`)}</span>
        <Button onClick={onClose} disabled={!!working}>Cancel</Button>
        <Button kind="primary" disabled={!!working || !enough || !ready || !!problem} onClick={() => void mergeAll()}>Merge</Button>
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
          <div className="photo-pano-kinds" role="radiogroup" aria-label="Projection">
            {(['cylindrical', 'perspective'] as const).map((k) => (
              <button key={k} type="button" role="radio" aria-checked={projection === k} className="btn quiet" data-on={projection === k || undefined} title={k === 'cylindrical' ? 'For a wide turn: the sides do not stretch' : 'Straight lines stay straight; for a narrower view'} onClick={() => setProjection(k)}>{k === 'cylindrical' ? 'Cylindrical' : 'Perspective'}</button>
            ))}
          </div>
          <Checkbox label="Auto crop" checked={crop} onChange={setCrop} />
        </div>
        <div className="photo-hdr-preview">
          {shown ? <img src={shown} alt="The joined picture" /> : <p role={problem ? 'alert' : undefined}>{problem ?? (enough ? 'Joining…' : 'Pick the overlapping shots, left to right.')}</p>}
        </div>
      </div>
    </Dialog>
  );
}
