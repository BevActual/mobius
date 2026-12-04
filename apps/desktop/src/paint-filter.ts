/**
 * Paint's filters (docs/design/paint.md, round 6): blur, sharpen and noise, applied to the marked layer (inside the
 * selection, when there is one). Each works on a copy of the layer's RGBA and gives the new pixels; colours are
 * premultiplied by their alpha while blurring, so see-through edges don't darken.
 */

export type FilterKind = 'blur' | 'sharpen' | 'noise';

export const FILTERS: readonly { kind: FilterKind; name: string; amount: { label: string; min: number; max: number; start: number; unit: string } }[] = [
  { kind: 'blur', name: 'Blur', amount: { label: 'Radius', min: 1, max: 100, start: 6, unit: 'px' } },
  { kind: 'sharpen', name: 'Sharpen', amount: { label: 'Amount', min: 1, max: 200, start: 60, unit: '%' } },
  { kind: 'noise', name: 'Add noise', amount: { label: 'Amount', min: 1, max: 100, start: 12, unit: '%' } },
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
  const a = new Float32Array(w * h * 4);
  for (let i = 0; i < data.length; i += 4) {
    const al = data[i + 3]! / 255;
    a[i] = data[i]! * al; a[i + 1] = data[i + 1]! * al; a[i + 2] = data[i + 2]! * al; a[i + 3] = data[i + 3]!;
  }
  // Three boxes of about a third of the radius add up to close to a Gaussian of that radius.
  const r = Math.max(1, Math.round(radius / 2));
  const b = new Float32Array(a.length);
  for (let pass = 0; pass < 3; pass++) { boxPass(a, b, w, h, r, true); boxPass(b, a, w, h, r, false); }
  return a;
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
  const b = blurred(data, w, h, kind === 'blur' ? amount : 2);
  for (let i = 0; i < data.length; i += 4) {
    const ba = b[i + 3]!;
    if (kind === 'blur') {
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
