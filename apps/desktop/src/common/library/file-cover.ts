import type { FileCover } from './work-cover';
import { windowPlays } from '../media/clip-play';
import { isNotesFailure, type FilePeek } from '@mobius/shared';
import { isCard, isPictureFile, locate, mediaUrl, parseCut } from '../media/cut-format';

/** A cover's longest sides, twice what a tile shows it at. */
const SIZE: [number, number] = [480, 360];

const kept = (canvas: HTMLCanvasElement) => canvas.toDataURL('image/webp', 0.85);

/** `w` by `h` made to fit a cover, never larger than it is. */
export function fitted(w: number, h: number): [number, number] {
  const scale = Math.min(1, SIZE[0] / w, SIZE[1] / h);
  return [Math.max(1, Math.round(w * scale)), Math.max(1, Math.round(h * scale))];
}

/** What Space shows of a file: a photo with its edits, as it looks in Photo, and anything else as Files reads it. */
export async function lookAt(path: string, max = 1600): Promise<FilePeek | null> {
  // A GIF is left as it is, so it still moves.
  const photo = /^photos\/(.+\.(?:png|jpe?g|webp|bmp))$/i.exec(path)?.[1];
  if (photo) {
    // One Photo can't read is shown as the file it is.
    const src = await import('../../apps/photo/photo-file').then(({ drawPhoto }) => drawPhoto(photo, max, (p, small) => window.mobius.photos?.read(p, small), max <= SIZE[0])).then((c) => c.toDataURL('image/webp', 0.92)).catch(() => null);
    if (src) return { kind: 'image', src };
  }
  return (await window.mobius.files?.peek?.(path)) ?? null;
}

/** Any file of the workspace as a small picture: a picture itself, a PDF's first page, a film's early moment; or the page (from 1) or second it was left at. */
export async function drawFile(kind: FileCover, path: string, from = 0): Promise<string | null> {
  if (kind === 'video') return film(path, from);
  const got = await (kind === 'picture' ? lookAt(path, SIZE[0]) : window.mobius.files?.peek?.(path));
  if (kind === 'pdf') return got?.kind === 'pdf' ? firstPage(got.src, SIZE[0], from) : null;
  return got?.kind === 'image' ? smaller(got.src) : null;
}

/** Drawn down, so a folder of photographs holds small pictures and not the photographs. */
async function smaller(src: string): Promise<string | null> {
  const img = new Image();
  img.src = src;
  await img.decode();
  // A drawing (SVG) with no size of its own is drawn at the size of the tile.
  const [w, h] = img.naturalWidth && img.naturalHeight ? fitted(img.naturalWidth, img.naturalHeight) : SIZE;
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  canvas.getContext('2d')!.drawImage(img, 0, 0, w, h);
  return kept(canvas);
}

/** A PDF's first page, or the one `at` (from 1), as a picture `width` pixels across. */
export async function firstPage(src: string, width = SIZE[0], at = 1): Promise<string | null> {
  const [{ getDocument, GlobalWorkerOptions }, { default: worker }] = await Promise.all([import('pdfjs-dist'), import('pdfjs-dist/build/pdf.worker.min.mjs?url')]);
  GlobalWorkerOptions.workerSrc = worker;
  const task = getDocument({ data: Uint8Array.from(atob(src.slice(src.indexOf(',') + 1)), (c) => c.charCodeAt(0)), enableXfa: false });
  // One locked with a password has nothing to show.
  task.onPassword = () => { void task.destroy(); };
  try {
    const doc = await task.promise, page = await doc.getPage(Math.min(Math.max(1, at), doc.numPages));
    const whole = page.getViewport({ scale: 1 });
    const viewport = page.getViewport({ scale: width / whole.width });
    const canvas = document.createElement('canvas');
    canvas.width = Math.round(viewport.width);
    canvas.height = Math.round(viewport.height);
    await page.render({ canvas, viewport }).promise;
    return kept(canvas);
  } finally { await task.destroy(); }
}

/** How long a film may take to show itself before its icon stands for it. */
const FILM_MS = 5000;

/** The clip a film's cut shows `from` seconds in, and where in that clip; the one it opens with, a moment in, from its start. */
async function clipAt(project: string, from: number): Promise<{ clip: string; at?: number } | null> {
  const got = await window.mobius.video?.readCut(project);
  if (!got || isNotesFailure(got) || !got.text) return null;
  const cut = parseCut(got.text), left = from > 0 ? locate(cut, from) : null, shot = cut.shots[left?.index ?? 0];
  if (left && shot && !isCard(shot)) return { clip: shot.clip, at: left.clipTime };
  return cut.shots[0] ? { clip: cut.shots[0].clip } : null;
}

/** A clip of a Video project a second in, or its cut's own, where it was left: the player reads only those (`video/<project>/<clip>`). */
async function film(path: string, from: number): Promise<string | null> {
  const [top, project, file, ...deeper] = path.split('/');
  if (top !== 'video' || !project || !file || deeper.length) return null;
  const shown = file === 'cut.json' ? await clipAt(project, from) : { clip: file }, clip = shown?.clip;
  if (!clip) return null;
  if (isPictureFile(clip)) return drawFile('picture', `video/${project}/${clip}`);
  // A film this window has no decoder for keeps its icon.
  if (!windowPlays(clip)) return null;
  const el = document.createElement('video');
  // Asked for as the window's own, or its picture could not be read back.
  el.crossOrigin = 'anonymous';
  el.muted = true;
  el.preload = 'auto';
  let blob = '';
  const once = (event: 'loadeddata' | 'seeked') => new Promise<void>((ok, fail) => {
    const late = window.setTimeout(() => fail(new Error('slow')), FILM_MS);
    el.addEventListener(event, () => { window.clearTimeout(late); ok(); }, { once: true });
    el.addEventListener('error', () => { window.clearTimeout(late); fail(new Error('unreadable')); }, { once: true });
  });
  try {
    const url = mediaUrl(project, clip, window.mobius.platform);
    // Linux's player does not read the media scheme itself (as in useVideo).
    if (window.mobius.platform === 'linux') blob = URL.createObjectURL(await (await fetch(url)).blob());
    const ready = once('loadeddata');
    el.src = blob || url;
    await ready;
    const there = once('seeked');
    el.currentTime = shown?.at ?? Math.min(1, (el.duration || 0) / 2);
    await there;
    const [w, h] = fitted(el.videoWidth, el.videoHeight);
    const canvas = document.createElement('canvas');
    canvas.width = w;
    canvas.height = h;
    canvas.getContext('2d')!.drawImage(el, 0, 0, w, h);
    return kept(canvas);
  } finally {
    el.removeAttribute('src');
    el.load();
    if (blob) URL.revokeObjectURL(blob);
  }
}
