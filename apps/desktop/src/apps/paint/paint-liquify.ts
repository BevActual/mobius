/**
 * Paint's liquify brush (Photoshop's Liquify, as a brush on the canvas): it moves the layer's pixels instead of
 * painting on them. Push drags them along with the brush; twirl turns them round its centre; pinch draws them in to
 * its centre and bloat swells them out. Each dab reads the pixels as they were before it (bilinear, colours
 * premultiplied by alpha so see-through edges stay clean) and writes them where the brush has moved them.
 */
import { falloff } from './paint-smudge';

export type LiquifyMode = 'push' | 'twirl' | 'pinch' | 'bloat';
export const LIQUIFY_MODES: readonly { id: LiquifyMode; name: string }[] = [
  { id: 'push', name: 'Push' }, { id: 'twirl', name: 'Twirl' }, { id: 'pinch', name: 'Pinch' }, { id: 'bloat', name: 'Bloat' },
];

/** How far one dab at full strength turns (radians), or draws in or swells (a share of the distance to the centre). */
const TWIRL = 0.12;
const PINCH = 0.06;

export interface LiquifyDab { x: number; y: number; r: number }
export type Box = { x0: number; y0: number; x1: number; y1: number };

/**
 * One dab of liquify on `data` (`width` × `height` RGBA), in place. `from` is where the brush was at the dab before
 * (push moves pixels by the way between them). `strength` is 0 to 1; `inside`, when given, is how much each pixel may
 * change (a selection's alpha). Twirl turns clockwise, or anticlockwise with `reverse`. Returns the box it changed.
 */
export function liquifyDab(data: Uint8ClampedArray, width: number, height: number, mode: LiquifyMode, dab: LiquifyDab, from: { x: number; y: number } | null, hardness: number, strength: number, inside?: Uint8ClampedArray | null, reverse = false): Box | null {
  const r = Math.max(1, dab.r);
  const dx = from ? dab.x - from.x : 0, dy = from ? dab.y - from.y : 0;
  if (mode === 'push' && dx === 0 && dy === 0) return null;
  const x0 = Math.max(0, Math.floor(dab.x - r)), x1 = Math.min(width - 1, Math.ceil(dab.x + r));
  const y0 = Math.max(0, Math.floor(dab.y - r)), y1 = Math.min(height - 1, Math.ceil(dab.y + r));
  if (x1 < x0 || y1 < y0) return null;
  // What the dab reads: the pixels as they were, premultiplied, over its reach and as far as a push may pull from.
  const m = Math.ceil(Math.hypot(dx, dy)) + 2;
  const sx0 = Math.max(0, x0 - m), sy0 = Math.max(0, y0 - m), sx1 = Math.min(width - 1, x1 + m), sy1 = Math.min(height - 1, y1 + m);
  const sw = sx1 - sx0 + 1, sh = sy1 - sy0 + 1;
  const src = new Float32Array(sw * sh * 4);
  for (let y = 0; y < sh; y++) {
    for (let x = 0; x < sw; x++) {
      const o = ((sy0 + y) * width + sx0 + x) * 4, k = (y * sw + x) * 4;
      const a = data[o + 3]! / 255;
      src[k] = data[o]! * a; src[k + 1] = data[o + 1]! * a; src[k + 2] = data[o + 2]! * a; src[k + 3] = data[o + 3]!;
    }
  }
  const px = [0, 0, 0, 0];
  const sample = (x: number, y: number) => {
    const fx = Math.min(sw - 1, Math.max(0, x - sx0)), fy = Math.min(sh - 1, Math.max(0, y - sy0));
    const ix = Math.min(sw - 2, Math.floor(fx)), iy = Math.min(sh - 2, Math.floor(fy));
    const tx = sw > 1 ? fx - Math.max(0, ix) : 0, ty = sh > 1 ? fy - Math.max(0, iy) : 0;
    const at = (xx: number, yy: number) => (Math.max(0, Math.min(sh - 1, yy)) * sw + Math.max(0, Math.min(sw - 1, xx))) * 4;
    const a = at(ix, iy), b = at(ix + 1, iy), c = at(ix, iy + 1), d = at(ix + 1, iy + 1);
    for (let n = 0; n < 4; n++) px[n] = (src[a + n]! * (1 - tx) + src[b + n]! * tx) * (1 - ty) + (src[c + n]! * (1 - tx) + src[d + n]! * tx) * ty;
  };
  let box: Box | null = null;
  for (let y = y0; y <= y1; y++) {
    for (let x = x0; x <= x1; x++) {
      const ox = x - dab.x, oy = y - dab.y;
      const o = (y * width + x) * 4;
      const f = falloff(Math.hypot(ox, oy) / r, hardness) * strength * (inside ? inside[o + 3]! / 255 : 1);
      if (f <= 0) continue;
      // Where this pixel's colour comes from: the inverse of the move.
      let fromX = x, fromY = y;
      if (mode === 'push') { fromX = x - dx * f; fromY = y - dy * f; }
      else if (mode === 'twirl') { const t = (reverse ? 1 : -1) * TWIRL * f, cos = Math.cos(t), sin = Math.sin(t); fromX = dab.x + ox * cos - oy * sin; fromY = dab.y + ox * sin + oy * cos; }
      else { const k = 1 + (mode === 'pinch' ? PINCH : -PINCH) * f; fromX = dab.x + ox * k; fromY = dab.y + oy * k; }
      sample(fromX, fromY);
      const pa = px[3]!;
      data[o + 3] = Math.round(pa);
      for (let c = 0; c < 3; c++) data[o + c] = pa > 0 ? Math.round((px[c]! / pa) * 255) : 0;
      if (!box) box = { x0: x, y0: y, x1: x, y1: y };
      else { box.x0 = Math.min(box.x0, x); box.y0 = Math.min(box.y0, y); box.x1 = Math.max(box.x1, x); box.y1 = Math.max(box.y1, y); }
    }
  }
  return box;
}
