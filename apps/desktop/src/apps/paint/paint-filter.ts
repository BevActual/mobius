/**
 * Paint's filters (docs/design/paint.md, round 6): blur, sharpen, noise, motion blur, pixelate and vignette, applied to the marked layer (inside the
 * selection, when there is one). Each works on a copy of the layer's RGBA and gives the new pixels; colours are
 * premultiplied by their alpha while blurring, so see-through edges don't darken.
 */

export type FilterKind = 'blur' | 'sharpen' | 'noise' | 'motion' | 'pixelate' | 'vignette';

export const FILTERS: readonly { kind: FilterKind; name: string; amount: { label: string; min: number; max: number; start: number; unit: string } }[] = [
  { kind: 'blur', name: 'Blur', amount: { label: 'Radius', min: 1, max: 100, start: 6, unit: 'px' } },
  { kind: 'sharpen', name: 'Sharpen', amount: { label: 'Amount', min: 1, max: 200, start: 60, unit: '%' } },
  { kind: 'noise', name: 'Add noise', amount: { label: 'Amount', min: 1, max: 100, start: 12, unit: '%' } },
  { kind: 'motion', name: 'Motion blur', amount: { label: 'Distance', min: 2, max: 200, start: 20, unit: 'px' } },
  { kind: 'pixelate', name: 'Pixelate', amount: { label: 'Cell size', min: 2, max: 200, start: 12, unit: 'px' } },
  { kind: 'vignette', name: 'Vignette', amount: { label: 'Amount', min: 1, max: 100, start: 40, unit: '%' } },
];

/** One pass of a box blur of radius `r` along rows (`horizontal`) or columns, from `src` into `out` (both premultiplied). */
function boxPass(src: Float32Array, out: Float32Array, w: number, h: number, r: number, horizontal: boolean): void {
  const lines = horizontal ? h : w, len = horizontal ? w : h;
  const step = horizontal ? 4 : w * 4;
  const norm = 1 / (2 * r + 1);
  for (let line = 0; line < lines; line++) {
    const base = horizontal ? line * w * 4 : line * 4;
    for (let c = 0; c < 4; c++) {
      // Edges repeat the last pixel, so the picture's border doesn't fade.
      const at = (i: number) => src[base + Math.min(len - 1, Math.max(0, i)) * step + c]!;
      let sum = 0;
      for (let i = -r; i <= r; i++) sum += at(i);
      for (let i = 0; i < len; i++) {
        out[base + i * step + c] = sum * norm;
        sum += at(i + r + 1) - at(i - r);
      }
    }
  }
}

/** A Gaussian-like blur of radius `radius`: three box passes each way, on premultiplied colour. */
export function blurred(data: Uint8ClampedArray, w: number, h: number, radius: number): Float32Array {
  const a = premultiplied(data);
  // Three boxes of about a third of the radius add up to close to a Gaussian of that radius.
  const r = Math.max(1, Math.round(radius / 2));
  const b = new Float32Array(a.length);
  for (let pass = 0; pass < 3; pass++) { boxPass(a, b, w, h, r, true); boxPass(b, a, w, h, r, false); }
  return a;
}

/** Premultiplied copy of RGBA pixels. */
function premultiplied(data: Uint8ClampedArray): Float32Array {
  const a = new Float32Array(data.length);
  for (let i = 0; i < data.length; i += 4) {
    const al = data[i + 3]! / 255;
    a[i] = data[i]! * al; a[i + 1] = data[i + 1]! * al; a[i + 2] = data[i + 2]! * al; a[i + 3] = data[i + 3]!;
  }
  return a;
}

/** A sideways streak `distance` px long, as a camera moving left to right: one box pass along the rows. */
export function streaked(data: Uint8ClampedArray, w: number, h: number, distance: number): Float32Array {
  const a = premultiplied(data);
  const b = new Float32Array(a.length);
  boxPass(a, b, w, h, Math.max(1, Math.round(distance / 2)), true);
  return b;
}

/** Square cells of `size` px, each the average colour of what it covers (see-through parts weigh less). */
export function pixelated(data: Uint8ClampedArray, w: number, h: number, size: number): Uint8ClampedArray<ArrayBuffer> {
  const out = new Uint8ClampedArray(data.length);
  for (let y0 = 0; y0 < h; y0 += size) {
    for (let x0 = 0; x0 < w; x0 += size) {
      const y1 = Math.min(h, y0 + size), x1 = Math.min(w, x0 + size);
      let r = 0, g = 0, bl = 0, al = 0;
      for (let y = y0; y < y1; y++) for (let x = x0; x < x1; x++) {
        const i = (y * w + x) * 4, a = data[i + 3]!;
        r += data[i]! * a; g += data[i + 1]! * a; bl += data[i + 2]! * a; al += a;
      }
      const n = (y1 - y0) * (x1 - x0);
      const cr = al ? r / al : 0, cg = al ? g / al : 0, cb = al ? bl / al : 0, ca = al / n;
      for (let y = y0; y < y1; y++) for (let x = x0; x < x1; x++) {
        const i = (y * w + x) * 4;
        out[i] = cr; out[i + 1] = cg; out[i + 2] = cb; out[i + 3] = ca;
      }
    }
  }
  return out;
}

/** A small, repeatable random sequence, so the same noise comes back for the same amount. */
function random(seed: number): () => number {
  let s = seed >>> 0 || 1;
  return () => { s ^= s << 13; s ^= s >>> 17; s ^= s << 5; return ((s >>> 0) % 100000) / 100000; };
}

/** `data` (`w` × `h` RGBA) with the filter applied, at `amount` (as FILTERS reads it). */
export function applyFilter(data: Uint8ClampedArray, w: number, h: number, kind: FilterKind, amount: number): Uint8ClampedArray<ArrayBuffer> {
  const out = new Uint8ClampedArray(data.length);
  if (kind === 'noise') {
    const rnd = random(0x9e3779b9 ^ Math.round(amount * 1000));
    const spread = (amount / 100) * 255;
    for (let i = 0; i < data.length; i += 4) {
      // The same change to red, green and blue: grain, not coloured speckle.
      const n = (rnd() + rnd() - 1) * spread;
      out[i] = data[i]! + n; out[i + 1] = data[i + 1]! + n; out[i + 2] = data[i + 2]! + n; out[i + 3] = data[i + 3]!;
    }
    return out;
  }
  if (kind === 'pixelate') return pixelated(data, w, h, Math.max(2, Math.round(amount)));
  if (kind === 'vignette') {
    // Darker toward the corners, on an ellipse that fits the picture: none in the middle, `amount` at the corners.
    const k = amount / 100, cx = (w - 1) / 2, cy = (h - 1) / 2;
    for (let y = 0; y < h; y++) {
      for (let x = 0; x < w; x++) {
        const dx = cx ? (x - cx) / cx : 0, dy = cy ? (y - cy) / cy : 0;
        const d = Math.min(1, Math.sqrt((dx * dx + dy * dy) / 2));
        const t = Math.max(0, Math.min(1, (d - 0.35) / 0.65));
        const f = 1 - k * t * t * (3 - 2 * t);
        const i = (y * w + x) * 4;
        out[i] = data[i]! * f; out[i + 1] = data[i + 1]! * f; out[i + 2] = data[i + 2]! * f; out[i + 3] = data[i + 3]!;
      }
    }
    return out;
  }
  const b = kind === 'motion' ? streaked(data, w, h, amount) : blurred(data, w, h, kind === 'blur' ? amount : 2);
  for (let i = 0; i < data.length; i += 4) {
    const ba = b[i + 3]!;
    if (kind === 'blur' || kind === 'motion') {
      out[i + 3] = ba;
      for (let c = 0; c < 3; c++) out[i + c] = ba > 0 ? (b[i + c]! / ba) * 255 : 0;
    } else {
      // Unsharp mask: the pixel pushed away from its blurred surroundings.
      const k = amount / 100;
      for (let c = 0; c < 3; c++) {
        const soft = ba > 0 ? (b[i + c]! / ba) * 255 : data[i + c]!;
        out[i + c] = data[i + c]! + (data[i + c]! - soft) * k;
      }
      out[i + 3] = data[i + 3]!;
    }
  }
  return out;
}

/** `before` and `after` mixed by `inside`'s alpha (the selection), so a filter changes only what is selected. */
export function within(before: Uint8ClampedArray, after: Uint8ClampedArray, inside: Uint8ClampedArray): void {
  for (let i = 0; i < after.length; i += 4) {
    const m = inside[i + 3]! / 255;
    if (m >= 1) continue;
    for (let c = 0; c < 4; c++) after[i + c] = before[i + c]! * (1 - m) + after[i + c]! * m;
  }
}
