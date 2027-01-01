import { MAX_FRAMES } from './paint-timeline';

/**
 * Paint's animation settings (docs/design/paint.md, "Animation"): how fast it plays, how long it is, how many drawings
 * either side show faint (onion skin: earlier ones red, later ones green) and whether it loops. Where the drawings are
 * is kept on the layers themselves (paint-timeline.ts). Export makes an animated PNG.
 */

export interface Animation {
  /** Frames per second. */
  fps: number;
  /** How many drawings before and after the one showing are seen faint (0 to 3). */
  before: number;
  after: number;
  /** How many frames a new drawing is held for. */
  hold: number;
  loop: boolean;
  /** How many frames it has; without it, it ends with its last drawing. */
  length?: number;
}

export const ANIMATION: Animation = { fps: 12, before: 2, after: 1, hold: 2, loop: true };
/** The speeds offered: hand-drawn work is mostly 12 or 24, with film's and video's own beside them. */
export const SPEEDS = [6, 8, 10, 12, 15, 24, 25, 30, 60] as const;
export const MAX_FPS = 60;
export const MAX_ONION = 3;
export const MAX_HOLD = 24;

/** What the file says of its animation. `flipbook` is one from before the timeline, whose layers were its frames. */
export interface ReadAnimation { settings: Animation; flipbook?: { background: boolean } }

/** The animation as the file keeps it (`mobius:animation`), or null when it is off or unreadable. */
export function readAnimation(s: string | undefined | null): ReadAnimation | null {
  if (!s) return null;
  try {
    const v = JSON.parse(s) as Partial<Animation> & { onion?: number; background?: boolean };
    const n = (x: unknown, lo: number, hi: number, d: number) => (typeof x === 'number' && Number.isFinite(x) ? Math.min(hi, Math.max(lo, Math.round(x))) : d);
    if (v.hold === undefined) {
      const onion = n(v.onion, 0, MAX_ONION, 1);
      return { settings: { fps: n(v.fps, 1, MAX_FPS, 8), before: onion, after: onion, hold: 1, loop: true }, flipbook: { background: v.background !== false } };
    }
    return { settings: {
      fps: n(v.fps, 1, MAX_FPS, ANIMATION.fps), before: n(v.before, 0, MAX_ONION, ANIMATION.before), after: n(v.after, 0, MAX_ONION, ANIMATION.after),
      hold: n(v.hold, 1, MAX_HOLD, ANIMATION.hold), loop: v.loop !== false, ...(v.length === undefined ? {} : { length: n(v.length, 1, MAX_FRAMES, 1) }),
    } };
  } catch { return null; }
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

/** One animated PNG of `frames` (PNG files of one size), each shown for its `holds` (one when not said) of 1/`fps` s; it loops forever unless `loop` is false. */
export function animatedPng(frames: readonly Uint8Array[], fps: number, holds?: readonly number[], loop = true): Uint8Array {
  if (frames.length === 0) throw new Error('no frames');
  const parts: Uint8Array[] = [new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10])];
  const first = chunksOf(frames[0]!);
  const ihdr = first.find((c) => c.type === 'IHDR')!.data;
  const w = new DataView(ihdr.buffer, ihdr.byteOffset).getUint32(0), h = new DataView(ihdr.buffer, ihdr.byteOffset).getUint32(4);
  parts.push(chunk('IHDR', ihdr));
  const actl = new Uint8Array(8);
  new DataView(actl.buffer).setUint32(0, frames.length);
  new DataView(actl.buffer).setUint32(4, loop ? 0 : 1); // how many times it plays: 0 is forever
  parts.push(chunk('acTL', actl));
  let seq = 0;
  frames.forEach((png, f) => {
    const cs = f === 0 ? first : chunksOf(png);
    const fctl = new Uint8Array(26);
    const v = new DataView(fctl.buffer);
    v.setUint32(0, seq++); v.setUint32(4, w); v.setUint32(8, h); // at 0, 0
    v.setUint16(20, holds?.[f] ?? 1); v.setUint16(22, Math.max(1, Math.round(fps))); // held / fps seconds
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
