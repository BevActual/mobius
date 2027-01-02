/**
 * What is drawn in a game, drawn in Paint: a strip of drawings goes there as an animation with a frame for each, and what
 * was painted comes back as a strip. The game's files keep what it is called there, so a painting changed is a game changed.
 */
import { isNotesFailure, type PaintDoc } from '@mobius/shared';
import type { Strip } from './play-flat';

/** The longest side of a strip that the engine shows as it is (look.rs). */
const MOST_DOTS = 4096;
/** A painting made for a thing with fewer dots than this is hard to draw in. */
const LEAST_HIGH = 480;
const THUMB = 256;

export const typeOf = (path: string): string => (/\.jpe?g$/i.test(path) ? 'image/jpeg' : /\.svg$/i.test(path) ? 'image/svg+xml' : 'image/png');
export const addressOf = (path: string, base64: string): string => `data:${typeOf(path)};base64,${base64}`;
/** A picture as it is, one written as SVG as large as it is seen. */
async function dots(address: string): Promise<{ from: CanvasImageSource; width: number; height: number }> {
  const from = Object.assign(new Image(), { src: address });
  await from.decode();
  const by = address.startsWith('data:image/svg') ? LEAST_HIGH / (from.naturalHeight || LEAST_HIGH) : 1;
  return { from, width: (from.naturalWidth || LEAST_HIGH) * by, height: (from.naturalHeight || LEAST_HIGH) * by };
}
const sheet = (wide: number, high: number) => {
  const c = Object.assign(document.createElement('canvas'), { width: Math.max(1, Math.round(wide)), height: Math.max(1, Math.round(high)) }), on = c.getContext('2d')!;
  on.imageSmoothingQuality = 'high';
  return [c, on] as const;
};
const pngOf = (c: HTMLCanvasElement) => c.toDataURL('image/png').split(',')[1]!;

/** How a strip's speed is said in frames, which an animation has a whole number of, each held for a while. */
export function framesOf(aSecond: number): { fps: number; hold: number } {
  if (aSecond >= 6) return { fps: Math.min(60, Math.round(aSecond)), hold: 1 };
  return { fps: 12, hold: Math.min(24, Math.max(1, Math.round(12 / aSecond))) };
}
/** The frames between two drawings that are never other than whole steps apart, and how many a second that is. */
export function speedOf(holds: readonly number[], fps: number): { step: number; aSecond: number } {
  const both = (a: number, b: number): number => (b ? both(b, a % b) : a), step = holds.reduce(both, 0) || 1;
  return { step, aSecond: Math.round((fps / step) * 10) / 10 };
}

/** Puts what is drawn in a new painting called `name`, and answers what it is called there. Throws what the person can be told. */
export async function toPaint(name: string, strip: Pick<Strip, 'drawings' | 'a_second'>, address: string): Promise<{ name: string; modified: number }> {
  const api = window.mobius.paint, n = strip.drawings ?? 1;
  if (!api) throw new Error('Paint is not available here.');
  const all = await dots(address), one = all.width / n, by = Math.max(1, Math.min(4, LEAST_HIGH / all.height)), [wide, high] = [Math.round(one * by), Math.round(all.height * by)];
  // The whole strip moved along behind each page, which keeps one written as SVG sharp.
  const frames = Array.from({ length: n }, (_, i) => { const [c, on] = sheet(wide, high); on.drawImage(all.from, -i * wide, 0, wide * n, high); return c; });
  const small = Math.min(1, THUMB / Math.max(wide, high)), [thumb, on] = sheet(wide * small, high * small), { fps, hold } = framesOf(strip.a_second ?? 8);
  on.drawImage(frames[0]!, 0, 0, thumb.width, thumb.height);
  const group = { id: 'drawings', name: 'Drawings', visible: true, opacity: 1 };
  const doc: PaintDoc = {
    width: wide, height: high, merged: pngOf(frames[0]!), thumbnail: pngOf(thumb),
    ...(n > 1 && { animation: JSON.stringify({ fps, before: 1, after: 1, hold, loop: true }) }),
    layers: frames.map((c, i) => ({ name: n > 1 ? `Drawing ${i + 1}` : 'Drawing', x: 0, y: 0, opacity: 1, visible: true, blend: 'src-over', data: pngOf(c), ...(n > 1 && { group, cel: { at: 1 + i * hold, hold } }) })),
  };
  const free = await api.freshName(name.replace(/[<>:"/\\|?*]+/g, ' ').slice(0, 80)), got = isNotesFailure(free) ? free : await api.save(free.name, doc, null);
  if (isNotesFailure(got)) throw new Error(got.message);
  return got;
}

/** What is painted there now, as a strip in one picture (base64 PNG), or null when there is no such painting. */
export async function fromPaint(name: string): Promise<{ base64: string; drawings: number; aSecond: number } | null> {
  const got = await window.mobius.paint?.read(name);
  if (!got || isNotesFailure(got)) return null;
  const [{ composite, readLayers }, { isMaster, layersAt, lengthOf, runsOf }] = await Promise.all([import('../paint/usePaint'), import('../paint/paint-timeline')]);
  const { layers, animation } = await readLayers(got), all = layers.filter((l) => !l.proposed && !isMaster(l));
  const runs = animation ? runsOf(all, lengthOf(all, animation.length)) : [{ at: 1, hold: 1 }], { step, aSecond } = speedOf(runs.map((r) => r.hold), animation?.fps ?? 12);
  const shown = runs.flatMap((r) => Array.from({ length: r.hold / step }, () => r.at)).slice(0, 64);
  const by = Math.min(1, MOST_DOTS / (got.width * shown.length), MOST_DOTS / got.height), [w, h] = [Math.max(1, Math.round(got.width * by)), Math.max(1, Math.round(got.height * by))];
  const [c, on] = sheet(w * shown.length, h);
  let last: { at: number; is: HTMLCanvasElement } | null = null;
  shown.forEach((at, i) => { if (last?.at !== at) last = { at, is: composite(layersAt(all, at), got.width, got.height) }; on.drawImage(last.is, i * w, 0, w, h); });
  return { base64: pngOf(c), drawings: shown.length, aSecond };
}

/** When each painting of a game was last brought in, on this computer. */
const seenKey = (path: string) => `mobius-play-painted:${path}`;
export const seenPaint = (path: string): Record<string, number> => { try { return JSON.parse(window.localStorage.getItem(seenKey(path)) ?? '{}') as Record<string, number>; } catch { return {}; } };
export const sawPaint = (path: string, name: string, when: number): void => { try { window.localStorage.setItem(seenKey(path), JSON.stringify({ ...seenPaint(path), [name]: when })); } catch { /* Not kept: it is brought in once more. */ } };

/** How many drawings a picture from elsewhere seems to have side by side: as many as are as wide as one is, or square when that is not known. */
export function drawingsIn(wide: number, high: number, one: number | null): number {
  const n = wide / high / (one ?? 1), near = Math.round(n);
  return near >= (one ? 2 : 3) && near <= 64 && Math.abs(n - near) / near < 0.03 ? near : 1;
}
/** One drawing in the middle of a page of another shape, its foot at the foot: the others of the same thing keep their size. */
export async function onPage(file: File, ratio: number): Promise<File> {
  const seen = await createImageBitmap(file), own = seen.width / seen.height;
  if (Math.abs(own / ratio - 1) < 0.02) { seen.close(); return file; }
  const [w, h] = own > ratio ? [seen.width, seen.width / ratio] : [seen.height * ratio, seen.height], [c, on] = sheet(w, h);
  on.drawImage(seen, (w - seen.width) / 2, h - seen.height);
  seen.close();
  const blob = await new Promise<Blob | null>((done) => c.toBlob(done, 'image/png'));
  return blob ? new File([blob], file.name.replace(/\.[a-z0-9]+$/i, '.png'), { type: 'image/png' }) : file;
}
