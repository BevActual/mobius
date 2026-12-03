/**
 * Paint's animation frames (docs/design/paint.md, round 7): with Animation on, each layer is a frame, bottom first, as
 * flipbook pages. The bottom layer can stay under every frame as the background. The marked layer is the frame shown,
 * with the frames either side faint behind it (onion skin: earlier ones red, later ones green), and Play runs them at
 * the picture's frames per second. Hidden layers are left out of the animation. Export makes an animated PNG.
 */

export interface Animation {
  /** Frames per second, 1 to 24. */
  fps: number;
  /** How many frames either side show faint (0 to 3). */
  onion: number;
  /** The bottom layer is under every frame rather than a frame of its own. */
  background: boolean;
}

export const ANIMATION: Animation = { fps: 8, onion: 1, background: true };
export const MAX_FPS = 24;
export const MAX_ONION = 3;

/** The animation as the file keeps it (`mobius:animation`), or null when it is off or unreadable. */
export function readAnimation(s: string | undefined | null): Animation | null {
  if (!s) return null;
  try {
    const v = JSON.parse(s) as Partial<Animation>;
    const n = (x: unknown, lo: number, hi: number, d: number) => (typeof x === 'number' && Number.isFinite(x) ? Math.min(hi, Math.max(lo, Math.round(x))) : d);
    return { fps: n(v.fps, 1, MAX_FPS, ANIMATION.fps), onion: n(v.onion, 0, MAX_ONION, ANIMATION.onion), background: v.background !== false };
  } catch { return null; }
}

interface FrameLike { id: string; visible: boolean }

/** The background layer (the bottom one, when the animation has one) of `layers` (top first). */
export const backgroundOf = <L extends FrameLike>(layers: readonly L[], anim: Animation): L | null =>
  anim.background && layers.length > 1 ? layers[layers.length - 1]! : null;

/** The frames in playing order (bottom layer first), hidden layers and the background left out. */
export function framesOf<L extends FrameLike>(layers: readonly L[], anim: Animation): L[] {
  const bg = backgroundOf(layers, anim);
  return layers.filter((l) => l !== bg && l.visible).reverse();
}

/** How a layer shows in the view: as it is, hidden, or faint as an earlier (-) or later (+) frame `n` away. */
export type FrameShow = { kind: 'as-is' } | { kind: 'hidden' } | { kind: 'onion'; side: -1 | 1; away: number };

/**
 * How each of `layers` (top first) shows when frame `at` (a layer id) is the one on screen: the background and that
 * frame as they are, `onion` frames either side faint, every other frame hidden. A layer that is not a frame (hidden,
 * or `at` not among them) shows as it is when it is `at`, so the marked layer is never lost from view.
 */
export function frameShows<L extends FrameLike>(layers: readonly L[], anim: Animation, at: string | null, onion = anim.onion): FrameShow[] {
  const bg = backgroundOf(layers, anim);
  const frames = framesOf(layers, anim);
  const i = frames.findIndex((f) => f.id === at);
  return layers.map((l) => {
    if (l === bg || l.id === at) return { kind: 'as-is' };
    const j = frames.indexOf(l);
    if (j < 0 || i < 0) return { kind: 'hidden' };
    const away = Math.abs(j - i);
    return away <= onion ? { kind: 'onion', side: j < i ? -1 : 1, away } : { kind: 'hidden' };
  });
}

/** How see-through an onion frame `away` frames off is: the nearest strongest. */
export const onionAlpha = (away: number) => 0.4 / away;

/** Onion colours: earlier frames red, later green. */
export const ONION_TINT = { [-1]: [226, 61, 61], [1]: [40, 170, 90] } as const;

// Animated PNG: the frames' PNGs (all the same size) joined into one file that plays (every browser shows it).

const CRC = (() => {
  const t = new Uint32Array(256);
  for (let n = 0; n < 256; n++) { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; t[n] = c >>> 0; }
  return t;
})();
function crc32(bytes: Uint8Array): number {
  let c = 0xffffffff;
  for (const b of bytes) c = CRC[(c ^ b) & 0xff]! ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

/** The chunks of a PNG file: type and data. */
export function chunksOf(png: Uint8Array): { type: string; data: Uint8Array }[] {
  const sig = [137, 80, 78, 71, 13, 10, 26, 10];
  if (png.length < 8 || sig.some((b, i) => png[i] !== b)) throw new Error('not a PNG');
  const view = new DataView(png.buffer, png.byteOffset, png.byteLength);
  const out: { type: string; data: Uint8Array }[] = [];
  for (let at = 8; at + 12 <= png.length;) {
    const len = view.getUint32(at);
    const type = String.fromCharCode(...png.subarray(at + 4, at + 8));
    out.push({ type, data: png.subarray(at + 8, at + 8 + len) });
    at += 12 + len;
    if (type === 'IEND') break;
  }
  return out;
}

function chunk(type: string, data: Uint8Array): Uint8Array {
  const out = new Uint8Array(12 + data.length);
  const view = new DataView(out.buffer);
  view.setUint32(0, data.length);
  for (let i = 0; i < 4; i++) out[4 + i] = type.charCodeAt(i);
  out.set(data, 8);
  view.setUint32(8 + data.length, crc32(out.subarray(4, 8 + data.length)));
  return out;
}

/** One animated PNG of `frames` (PNG files of one size), each shown for 1/`fps` s, looping forever. */
export function animatedPng(frames: readonly Uint8Array[], fps: number): Uint8Array {
  if (frames.length === 0) throw new Error('no frames');
  const parts: Uint8Array[] = [new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10])];
  const first = chunksOf(frames[0]!);
  const ihdr = first.find((c) => c.type === 'IHDR')!.data;
  const w = new DataView(ihdr.buffer, ihdr.byteOffset).getUint32(0), h = new DataView(ihdr.buffer, ihdr.byteOffset).getUint32(4);
  parts.push(chunk('IHDR', ihdr));
  const actl = new Uint8Array(8);
  new DataView(actl.buffer).setUint32(0, frames.length); // frames; plays (0) forever
  parts.push(chunk('acTL', actl));
  let seq = 0;
  frames.forEach((png, f) => {
    const cs = f === 0 ? first : chunksOf(png);
    const fctl = new Uint8Array(26);
    const v = new DataView(fctl.buffer);
    v.setUint32(0, seq++); v.setUint32(4, w); v.setUint32(8, h); // at 0, 0
    v.setUint16(20, 1); v.setUint16(22, Math.max(1, Math.round(fps))); // 1/fps seconds
    fctl[24] = 0; fctl[25] = 0; // nothing kept between frames; drawn over a clear canvas
    parts.push(chunk('fcTL', fctl));
    for (const c of cs) {
      if (c.type !== 'IDAT') continue;
      if (f === 0) { parts.push(chunk('IDAT', c.data)); continue; }
      const fd = new Uint8Array(4 + c.data.length);
      new DataView(fd.buffer).setUint32(0, seq++);
      fd.set(c.data, 4);
      parts.push(chunk('fdAT', fd));
    }
  });
  parts.push(chunk('IEND', new Uint8Array(0)));
  const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0));
  let at = 0;
  for (const p of parts) { out.set(p, at); at += p.length; }
  return out;
}
