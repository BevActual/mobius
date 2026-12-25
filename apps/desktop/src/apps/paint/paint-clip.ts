import { isNotesFailure, type PaintSoundData } from '@mobius/shared';
import { frameOf, type ClipPicture, type ClipSound, type Still } from '../../common/media/clip-picture';
import { startOf } from './paint-sound';
import { isMaster, layersAt, lengthOf, rowsOf, runsOf, type CelLayer } from './paint-timeline';
import { blankCanvas, composite, readLayers, type PaintLayer } from './usePaint';

/**
 * A Paint animation as Video draws it: each picture of it put together once and kept, cut down to its painted part.
 * Its drawings alone are see-through where nothing is painted; the layers that stay still (the painted background) come
 * in only when the whole picture is asked for.
 */

/** The layers that move, and what is clipped to them: a still layer over a drawing's own shape belongs to it. */
export function movingLayers<L extends CelLayer>(layers: readonly L[]): L[] {
  let base = false;
  return [...layers].reverse().filter((l) => { if (!l.clip) base = !!l.cel; return l.cel ? true : !!l.clip && base; }).reverse();
}

/** Pictures larger than this are kept smaller: a film is at most this wide, and there are many of them. */
const MOST = 1920;
/** How much one animation may keep, in pixels: about 500 MB. Past it, its pictures are kept at three quarters the size. */
const KEPT = 125_000_000;

/** `c` cut down to where there is something on it, `k` its size; null when there is nothing. */
function cutDown(c: HTMLCanvasElement, k: number): Still | null {
  const { width: w, height: h } = c;
  const px = new Uint32Array(c.getContext('2d', { willReadFrequently: true })!.getImageData(0, 0, w, h).data.buffer);
  let top = -1, bottom = 0, left = w, right = 0;
  for (let y = 0; y < h; y++) {
    const row = y * w;
    let a = 0;
    while (a < w && px[row + a] === 0) a++;
    if (a === w) continue;
    let b = w - 1;
    while (px[row + b] === 0) b--;
    if (top < 0) top = y;
    bottom = y + 1; left = Math.min(left, a); right = Math.max(right, b + 1);
  }
  if (top < 0) return null;
  const sw = right - left, sh = bottom - top;
  const out = blankCanvas(Math.max(1, Math.round(sw * k)), Math.max(1, Math.round(sh * k)));
  const g = out.getContext('2d')!;
  g.imageSmoothingQuality = 'high';
  g.drawImage(c, left, top, sw, sh, 0, 0, out.width, out.height);
  return { image: out, box: { x: left / w, y: top / h, w: sw / w, h: sh / h } };
}
const smaller = (s: Still | null, k: number): Still | null => {
  if (!s) return s;
  const from = s.image as HTMLCanvasElement;
  const out = blankCanvas(Math.max(1, Math.round(from.width * k)), Math.max(1, Math.round(from.height * k)));
  const g = out.getContext('2d')!;
  g.imageSmoothingQuality = 'high';
  g.drawImage(from, 0, 0, out.width, out.height);
  return { ...s, image: out };
};

// A sound's address, for as long as the window is open: read again only when the file's own copy is another.
const addresses = new Map<string, Promise<{ url: string; seconds: number } | null>>();
function addressOf(name: string, s: PaintSoundData): Promise<{ url: string; seconds: number } | null> {
  const key = [name, s.id, s.file, s.bytes].join('\n');
  let got = addresses.get(key);
  if (!got) {
    got = (async () => {
      const read = await window.mobius.paint?.soundData?.(name, s.id);
      if (!read || isNotesFailure(read)) return null;
      const url = URL.createObjectURL(new Blob([Uint8Array.from(atob(read.data), (c) => c.charCodeAt(0))], { type: soundType(s.file) }));
      const el = new Audio();
      const seconds = await new Promise<number>((done) => { el.onloadedmetadata = () => done(el.duration); el.onerror = () => done(0); el.preload = 'metadata'; el.src = url; });
      return Number.isFinite(seconds) && seconds > 0 ? { url, seconds } : null;
    })().catch(() => null);
    addresses.set(key, got);
    void got.then((g) => { if (!g) addresses.delete(key); });
  }
  return got;
}
const TYPES: Record<string, string> = { mp3: 'audio/mpeg', wav: 'audio/wav', m4a: 'audio/mp4', aac: 'audio/aac', flac: 'audio/flac', ogg: 'audio/ogg', opus: 'audio/ogg' };
const soundType = (file: string) => TYPES[file.split('.').pop()!.toLowerCase()] ?? 'application/octet-stream';

/** The Paint picture `name`, ready to be drawn at any moment. `whole`: with its still layers too. Throws when it cannot be read. */
export async function paintPicture(name: string, whole = false): Promise<ClipPicture> {
  const api = window.mobius.paint;
  if (!api) throw new Error('Paint is not available here.');
  const got = await api.read(name);
  if (isNotesFailure(got)) throw new Error(got.message);
  const { layers, animation } = await readLayers(got);
  // Layers Mobius offers are not in the picture until they are kept.
  const all = layers.filter((l) => !l.proposed && !isMaster(l));
  const moving = movingLayers(all);
  const shown: PaintLayer[] = whole || !moving.length ? all : moving;
  const fps = animation?.fps ?? 12, length = lengthOf(all, animation?.length);
  const runs = runsOf(shown, length);
  const full = Math.min(1, MOST / Math.max(got.width, got.height));
  const stills: (Still | null)[] = [];
  const sheet = blankCanvas(got.width, got.height);
  let k = full, held = 0;
  for (const r of runs) {
    const s = cutDown(composite(layersAt(shown, r.at), got.width, got.height, sheet), k);
    stills.push(s);
    held += s ? (s.image as HTMLCanvasElement).width * (s.image as HTMLCanvasElement).height : 0;
    if (held > KEPT) { k *= 0.75; held *= 0.75 * 0.75; stills.forEach((x, i) => { stills[i] = smaller(x, 0.75); }); }
    // Putting pictures together is work: the window gets a turn between them.
    await new Promise((next) => window.setTimeout(next));
  }
  const sounds: ClipSound[] = [];
  for (const s of animation ? got.sounds ?? [] : []) {
    const there = s.muted ? null : await addressOf(name, s);
    if (there) sounds.push({ id: s.id, file: s.file, url: there.url, at: startOf(s, fps), from: s.from, seconds: there.seconds, volume: s.volume });
  }
  return {
    sounds,
    width: got.width, height: got.height, seconds: length / fps,
    parts: rowsOf(all).filter((row) => row.visible && all.some((l) => l.cel && (l.group?.id ?? l.id) === row.id)).map((row) => row.name),
    still: moving.length > 0 && all.some((l) => l.visible && !moving.includes(l)),
    at(t, how) {
      const f = frameOf(t, fps, length, how?.loop);
      const i = runs.findIndex((r) => f >= r.at && f < r.at + r.hold);
      return stills[i] ?? null;
    },
  };
}
