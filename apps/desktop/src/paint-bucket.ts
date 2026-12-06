import { floodMask } from './paint-select';

/**
 * The paint bucket (Procreate's ColorDrop, Photoshop's Paint Bucket): the area like the pixel clicked, read from the
 * picture as shown (every layer, so line art on its own layer holds the colour in) or from one layer, grown by `gap`
 * pixels so the fill tucks under soft line edges instead of leaving a pale fringe. Returns the mask (255 where the
 * colour goes) and the box it covers, or null when nothing would be filled.
 */
export function bucketMask(data: Uint8ClampedArray, w: number, h: number, x: number, y: number, tolerance: number, gap: number): { mask: Uint8Array; box: { x0: number; y0: number; x1: number; y1: number } } | null {
  let mask = floodMask(data, w, h, x, y, tolerance, true);
  for (let n = 0; n < gap; n++) mask = grow(mask, w, h);
  let x0 = w, y0 = h, x1 = -1, y1 = -1;
  for (let yy = 0; yy < h; yy++) for (let xx = 0; xx < w; xx++) {
    if (!mask[yy * w + xx]) continue;
    if (xx < x0) x0 = xx; if (xx > x1) x1 = xx; if (yy < y0) y0 = yy; if (yy > y1) y1 = yy;
  }
  return x1 < 0 ? null : { mask, box: { x0, y0, x1: x1 + 1, y1: y1 + 1 } };
}

/** The mask one pixel wider each way (its four neighbours). */
function grow(m: Uint8Array, w: number, h: number): Uint8Array {
  const out = m.slice();
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const i = y * w + x;
    if (m[i]) continue;
    if ((x > 0 && m[i - 1]) || (x < w - 1 && m[i + 1]) || (y > 0 && m[i - w]) || (y < h - 1 && m[i + w])) out[i] = 255;
  }
  return out;
}
