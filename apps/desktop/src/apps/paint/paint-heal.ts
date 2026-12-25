import { pickSource } from '../photo/photo-edit';

/**
 * Paint's healing brush (docs/design/paint.md, round 4), as Photoshop's spot healing brush: paint over a mark, and on
 * letting go the painted part is filled from a nearby patch that looks most like its surroundings, the patch's colour
 * moved to match what is around the mark. It uses Photo's choice of patch (`pickSource`).
 */

export interface HealBox { x0: number; y0: number; x1: number; y1: number }

/**
 * The healed pixels for a stroke: `data` is the layer's RGBA (`width` × `height`), `cover` the stroke's RGBA at the
 * same size (its alpha is how much each pixel is healed), `box` the stroke's bounds. Returns the box's RGBA as it is to be
 * after healing (see-through patches heal to see-through), with where the patch came from; null when nothing heals.
 */
export function healStroke(data: Uint8ClampedArray, width: number, height: number, cover: Uint8ClampedArray, box: HealBox): { x: number; y: number; w: number; h: number; pixels: Uint8ClampedArray<ArrayBuffer>; from: [number, number] } | null {
  const x0 = Math.max(0, Math.floor(box.x0)), y0 = Math.max(0, Math.floor(box.y0));
  const x1 = Math.min(width - 1, Math.ceil(box.x1)), y1 = Math.min(height - 1, Math.ceil(box.y1));
  if (x1 < x0 || y1 < y0) return null;
  const cx = (x0 + x1) / 2, cy = (y0 + y1) / 2;
  const r = Math.max(2, Math.max(x1 - x0, y1 - y0) / 2);
  const [sx, sy] = pickSource(data, width, height, cx, cy, r);
  const dx = Math.round(sx - cx), dy = Math.round(sy - cy);
  if (!dx && !dy) return null;
  // The colour round the mark against the same ring round the patch: the patch is moved by the difference.
  const pad = Math.max(3, Math.round(r * 0.4));
  const t: [number, number, number] = [0, 0, 0], q: [number, number, number] = [0, 0, 0];
  let n = 0;
  for (let y = y0 - pad; y <= y1 + pad; y++) {
    for (let x = x0 - pad; x <= x1 + pad; x++) {
      const fx = x + dx, fy = y + dy;
      if (x < 0 || y < 0 || x >= width || y >= height || fx < 0 || fy < 0 || fx >= width || fy >= height) continue;
      const i = (y * width + x) * 4;
      if (cover[i + 3]! > 8) continue;
      const j = (fy * width + fx) * 4;
      for (let c = 0; c < 3; c++) { t[c] = t[c]! + data[i + c]!; q[c] = q[c]! + data[j + c]!; }
      n++;
    }
  }
  const shift = n ? [(t[0]! - q[0]!) / n, (t[1]! - q[1]!) / n, (t[2]! - q[2]!) / n] : [0, 0, 0];
  const w = x1 - x0 + 1, h = y1 - y0 + 1;
  const pixels = new Uint8ClampedArray(w * h * 4);
  let any = false;
  for (let y = y0; y <= y1; y++) {
    for (let x = x0; x <= x1; x++) {
      const i = (y * width + x) * 4, o = ((y - y0) * w + (x - x0)) * 4;
      // A brush's soft edge still heals most of the way, so no faint ring of the mark is left round the stroke.
      const k = Math.min(1, (cover[i + 3]! / 255) * 1.8);
      if (!k) { for (let c = 0; c < 4; c++) pixels[o + c] = data[i + c]!; continue; }
      const fx = Math.min(width - 1, Math.max(0, x + dx)), fy = Math.min(height - 1, Math.max(0, y + dy));
      const j = (fy * width + fx) * 4;
      // The layer and the patch mixed by how much the stroke covered, alpha and all.
      const da = data[i + 3]! / 255, sa = data[j + 3]! / 255;
      const a = da * (1 - k) + sa * k;
      for (let c = 0; c < 3; c++) pixels[o + c] = a > 0 ? (data[i + c]! * da * (1 - k) + (data[j + c]! + shift[c]!) * sa * k) / a : 0;
      pixels[o + 3] = Math.round(a * 255);
      any = true;
    }
  }
  return any ? { x: x0, y: y0, w, h, pixels, from: [sx, sy] } : null;
}
