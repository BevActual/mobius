/**
 * Photo's Merge to HDR (Lightroom's Photo Merge > HDR, kept small): bracketed shots of one scene, each exposed
 * differently, made into one picture that keeps the shadows of the bright shot and the highlights of the dark one.
 *
 * It is exposure fusion (Mertens, Kautz and Van Reeth, "Exposure Fusion", 2007): each pixel of each shot is weighed by
 * how much detail it has (contrast), how colourful it is (saturation) and how near the middle of the range it sits
 * (well-exposedness); the shots are then blended with those weights over a Laplacian pyramid, so the joins never show.
 * No radiance map or tone mapping is needed, and the result is an ordinary picture. Shots taken by hand are first
 * lined up by a whole-pixel shift found with median threshold bitmaps (Ward, "Fast, Robust Image Registration for
 * Compositing High Dynamic Range Photographs from Hand-Held Exposures", 2003), which do not mind the exposure.
 */

/** A picture as linear rows of RGB, each 0 to 1. */
export interface Rgb { w: number; h: number; data: Float32Array }

/** The fewest and most shots merged. */
export const MIN_SHOTS = 2;
export const MAX_SHOTS = 9;
/** The longest side a merge is made at. */
export const HDR_MAX = 2400;
/** Shots taken within this many seconds of each other are taken for one bracket. */
export const BRACKET_SECONDS = 4;

/** From an image's RGBA bytes. */
export function fromRgba(rgba: Uint8ClampedArray, w: number, h: number): Rgb {
  const data = new Float32Array(w * h * 3);
  for (let i = 0, j = 0; i < w * h; i++, j += 4) {
    data[i * 3] = rgba[j]! / 255;
    data[i * 3 + 1] = rgba[j + 1]! / 255;
    data[i * 3 + 2] = rgba[j + 2]! / 255;
  }
  return { w, h, data };
}

/** To RGBA bytes, opaque. */
export function toRgba(p: Rgb): Uint8ClampedArray<ArrayBuffer> {
  const out = new Uint8ClampedArray(p.w * p.h * 4);
  for (let i = 0, j = 0; i < p.w * p.h; i++, j += 4) {
    out[j] = Math.round(p.data[i * 3]! * 255);
    out[j + 1] = Math.round(p.data[i * 3 + 1]! * 255);
    out[j + 2] = Math.round(p.data[i * 3 + 2]! * 255);
    out[j + 3] = 255;
  }
  return out;
}

const gray = (p: Rgb): Float32Array => {
  const g = new Float32Array(p.w * p.h);
  for (let i = 0; i < g.length; i++) g[i] = 0.299 * p.data[i * 3]! + 0.587 * p.data[i * 3 + 1]! + 0.114 * p.data[i * 3 + 2]!;
  return g;
};

/** Half the size, each pixel the mean of four (for the alignment's bitmaps). */
function halve(g: Float32Array, w: number, h: number): { g: Float32Array; w: number; h: number } {
  const hw = Math.max(1, w >> 1), hh = Math.max(1, h >> 1);
  const out = new Float32Array(hw * hh);
  for (let y = 0; y < hh; y++) {
    for (let x = 0; x < hw; x++) {
      const x0 = Math.min(w - 1, x * 2), y0 = Math.min(h - 1, y * 2), x1 = Math.min(w - 1, x0 + 1), y1 = Math.min(h - 1, y0 + 1);
      out[y * hw + x] = (g[y0 * w + x0]! + g[y0 * w + x1]! + g[y1 * w + x0]! + g[y1 * w + x1]!) / 4;
    }
  }
  return { g: out, w: hw, h: hh };
}

/** The median threshold bitmap and the mask of pixels too near the median to trust. */
function bitmaps(g: Float32Array): { bits: Uint8Array; sure: Uint8Array } {
  const sorted = Float32Array.from(g).sort();
  const median = sorted[sorted.length >> 1] ?? 0.5;
  const bits = new Uint8Array(g.length), sure = new Uint8Array(g.length);
  for (let i = 0; i < g.length; i++) {
    bits[i] = g[i]! > median ? 1 : 0;
    sure[i] = Math.abs(g[i]! - median) > 4 / 255 ? 1 : 0;
  }
  return { bits, sure };
}

/** How many sure pixels differ with `b` moved by (dx, dy). */
function differ(a: { bits: Uint8Array; sure: Uint8Array }, b: { bits: Uint8Array; sure: Uint8Array }, w: number, h: number, dx: number, dy: number): number {
  let n = 0;
  for (let y = Math.max(0, dy); y < Math.min(h, h + dy); y++) {
    const row = y * w, from = (y - dy) * w;
    for (let x = Math.max(0, dx); x < Math.min(w, w + dx); x++) {
      const i = row + x, j = from + x - dx;
      if ((a.bits[i]! ^ b.bits[j]!) & a.sure[i]! & b.sure[j]!) n++;
    }
  }
  return n;
}

/**
 * The whole-pixel shift that lines `other` up with `base` (the shift to move `other` by), searched coarse to fine:
 * each level of `levels` halvings doubles the reach, up to 2^levels pixels either way.
 */
export function alignShift(base: Rgb, other: Rgb, levels = 6): { dx: number; dy: number } {
  if (base.w !== other.w || base.h !== other.h) return { dx: 0, dy: 0 };
  const a = [{ g: gray(base), w: base.w, h: base.h }];
  const b = [{ g: gray(other), w: other.w, h: other.h }];
  for (let l = 0; l < levels && a[l]!.w > 16 && a[l]!.h > 16; l++) {
    a.push(halve(a[l]!.g, a[l]!.w, a[l]!.h));
    b.push(halve(b[l]!.g, b[l]!.w, b[l]!.h));
  }
  let dx = 0, dy = 0;
  for (let l = a.length - 1; l >= 0; l--) {
    const { w, h } = a[l]!;
    const ma = bitmaps(a[l]!.g), mb = bitmaps(b[l]!.g);
    let best = Infinity, bx = dx, by = dy;
    for (let sy = -1; sy <= 1; sy++) {
      for (let sx = -1; sx <= 1; sx++) {
        const n = differ(ma, mb, w, h, dx + sx, dy + sy);
        if (n < best) { best = n; bx = dx + sx; by = dy + sy; }
      }
    }
    dx = bx; dy = by;
    if (l > 0) { dx *= 2; dy *= 2; }
  }
  return { dx, dy };
}

/** `p` moved by (dx, dy), its edges carried out to fill the gap. */
export function shifted(p: Rgb, dx: number, dy: number): Rgb {
  if (dx === 0 && dy === 0) return p;
  const data = new Float32Array(p.data.length);
  for (let y = 0; y < p.h; y++) {
    const sy = Math.min(p.h - 1, Math.max(0, y - dy));
    for (let x = 0; x < p.w; x++) {
      const sx = Math.min(p.w - 1, Math.max(0, x - dx));
      const i = (y * p.w + x) * 3, j = (sy * p.w + sx) * 3;
      data[i] = p.data[j]!; data[i + 1] = p.data[j + 1]!; data[i + 2] = p.data[j + 2]!;
    }
  }
  return { w: p.w, h: p.h, data };
}

/** One plane of a pyramid: `c` channels of `w` × `h`. */
interface Plane { w: number; h: number; c: number; data: Float32Array }

const K = [1 / 16, 4 / 16, 6 / 16, 4 / 16, 1 / 16];

/** An index past an edge, mirrored back in. */
const reflect = (i: number, n: number) => Math.min(n - 1, Math.max(0, i < 0 ? -i : i >= n ? 2 * n - 2 - i : i));

/** Blurred with the 5-tap binomial kernel and halved. */
function down(p: Plane): Plane {
  const { w, h, c } = p;
  const dw = Math.max(1, (w + 1) >> 1), dh = Math.max(1, (h + 1) >> 1);
  // Across first, keeping only the columns kept; then down, keeping only the rows kept.
  const tmp = new Float32Array(dw * h * c);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < dw; x++) {
      for (let k = 0; k < c; k++) {
        let s = 0;
        for (let t = -2; t <= 2; t++) s += K[t + 2]! * p.data[(y * w + reflect(2 * x + t, w)) * c + k]!;
        tmp[(y * dw + x) * c + k] = s;
      }
    }
  }
  const out = new Float32Array(dw * dh * c);
  for (let y = 0; y < dh; y++) {
    for (let x = 0; x < dw; x++) {
      for (let k = 0; k < c; k++) {
        let s = 0;
        for (let t = -2; t <= 2; t++) s += K[t + 2]! * tmp[(reflect(2 * y + t, h) * dw + x) * c + k]!;
        out[(y * dw + x) * c + k] = s;
      }
    }
  }
  return { w: dw, h: dh, c, data: out };
}

/** `p` doubled to `w` × `h`, bilinearly. */
function up(p: Plane, w: number, h: number): Plane {
  const { c } = p;
  const out = new Float32Array(w * h * c);
  for (let y = 0; y < h; y++) {
    const fy = Math.min(p.h - 1, y / 2), y0 = Math.floor(fy), y1 = Math.min(p.h - 1, y0 + 1), ty = fy - y0;
    for (let x = 0; x < w; x++) {
      const fx = Math.min(p.w - 1, x / 2), x0 = Math.floor(fx), x1 = Math.min(p.w - 1, x0 + 1), tx = fx - x0;
      for (let k = 0; k < c; k++) {
        const a = p.data[(y0 * p.w + x0) * c + k]!, b = p.data[(y0 * p.w + x1) * c + k]!;
        const d = p.data[(y1 * p.w + x0) * c + k]!, e = p.data[(y1 * p.w + x1) * c + k]!;
        out[(y * w + x) * c + k] = (a + (b - a) * tx) * (1 - ty) + (d + (e - d) * tx) * ty;
      }
    }
  }
  return { w, h, c, data: out };
}

function gaussianPyramid(p: Plane, levels: number): Plane[] {
  const out = [p];
  for (let l = 1; l < levels; l++) out.push(down(out[l - 1]!));
  return out;
}

/** How many levels a pyramid of a `w` × `h` picture has: down to about 8 pixels on its shorter side. */
const levelsFor = (w: number, h: number) => Math.max(1, Math.floor(Math.log2(Math.min(w, h) / 8)) + 1);

/**
 * Each shot's weight at each pixel (Mertens et al.): contrast × saturation × well-exposedness, each to the power given
 * (1 by default), normalised so the shots' weights add to 1.
 */
export function fusionWeights(shots: readonly Rgb[], power = { contrast: 1, saturation: 1, exposure: 1 }): Float32Array[] {
  const { w, h } = shots[0]!;
  const weights = shots.map((p) => {
    const g = gray(p);
    const out = new Float32Array(w * h);
    for (let y = 0; y < h; y++) {
      for (let x = 0; x < w; x++) {
        const i = y * w + x;
        const at = (xx: number, yy: number) => g[Math.min(h - 1, Math.max(0, yy)) * w + Math.min(w - 1, Math.max(0, xx))]!;
        const contrast = Math.abs(at(x - 1, y) + at(x + 1, y) + at(x, y - 1) + at(x, y + 1) - 4 * g[i]!);
        const r = p.data[i * 3]!, gg = p.data[i * 3 + 1]!, b = p.data[i * 3 + 2]!;
        const mean = (r + gg + b) / 3;
        const saturation = Math.sqrt(((r - mean) ** 2 + (gg - mean) ** 2 + (b - mean) ** 2) / 3);
        const well = (v: number) => Math.exp(-((v - 0.5) ** 2) / (2 * 0.2 * 0.2));
        const exposure = well(r) * well(gg) * well(b);
        out[i] = (contrast + 1e-3) ** power.contrast * (saturation + 1e-3) ** power.saturation * exposure ** power.exposure + 1e-12;
      }
    }
    return out;
  });
  for (let i = 0; i < w * h; i++) {
    let sum = 0;
    for (const wt of weights) sum += wt[i]!;
    for (const wt of weights) wt[i] = wt[i]! / sum;
  }
  return weights;
}

/** The shots (one size, lined up) fused into one picture. */
export function fuse(shots: readonly Rgb[]): Rgb {
  const first = shots[0]!;
  const { w, h } = first;
  if (shots.length === 1) return first;
  const levels = levelsFor(w, h);
  const weights = fusionWeights(shots);
  let blended: Plane[] | null = null;
  for (const [s, shot] of shots.entries()) {
    const gw = gaussianPyramid({ w, h, c: 1, data: weights[s]! }, levels);
    const gp = gaussianPyramid({ w, h, c: 3, data: shot.data }, levels);
    // The Laplacian pyramid: each level less the one below it, doubled; the last is the smallest itself.
    const lap = gp.map((p, l) => {
      if (l === levels - 1) return p;
      const u = up(gp[l + 1]!, p.w, p.h);
      const d = new Float32Array(p.data.length);
      for (let i = 0; i < d.length; i++) d[i] = p.data[i]! - u.data[i]!;
      return { ...p, data: d };
    });
    if (!blended) blended = lap.map((p) => ({ ...p, data: new Float32Array(p.data.length) }));
    for (let l = 0; l < levels; l++) {
      const out = blended[l]!.data, lp = lap[l]!.data, wt = gw[l]!.data;
      for (let i = 0; i < wt.length; i++) {
        const k = wt[i]!;
        out[i * 3] = out[i * 3]! + k * lp[i * 3]!;
        out[i * 3 + 1] = out[i * 3 + 1]! + k * lp[i * 3 + 1]!;
        out[i * 3 + 2] = out[i * 3 + 2]! + k * lp[i * 3 + 2]!;
      }
    }
  }
  // Collapsed from the smallest level up.
  let p = blended![levels - 1]!;
  for (let l = levels - 2; l >= 0; l--) {
    const u = up(p, blended![l]!.w, blended![l]!.h);
    const d = blended![l]!.data;
    for (let i = 0; i < d.length; i++) u.data[i] = u.data[i]! + d[i]!;
    p = u;
  }
  for (let i = 0; i < p.data.length; i++) p.data[i] = Math.min(1, Math.max(0, p.data[i]!));
  return { w, h, data: p.data };
}

/** Lines each shot up with the first, then fuses them. */
export function mergeHdr(shots: readonly Rgb[], align = true): { picture: Rgb; shifts: { dx: number; dy: number }[] } {
  const base = shots[0]!;
  const shifts = shots.map((s, i) => (i === 0 || !align ? { dx: 0, dy: 0 } : alignShift(base, s)));
  const lined = shots.map((s, i) => shifted(s, shifts[i]!.dx, shifts[i]!.dy));
  return { picture: fuse(lined), shifts };
}

/**
 * The bracket a photo is in: the photos taken within a few seconds of it, one after another (as a camera shoots a
 * bracket), in their order; or, with no times to go by, it and the two after it.
 */
export function bracketAround<T extends { path: string; taken?: string }>(list: readonly T[], at: number): T[] {
  const here = list[at];
  if (!here) return [];
  const time = (p: T) => (p.taken ? Date.parse(p.taken) : NaN);
  if (!Number.isFinite(time(here))) return list.slice(at, at + 3);
  let from = at, to = at;
  while (from > 0 && Math.abs(time(list[from - 1]!) - time(list[from]!)) <= BRACKET_SECONDS * 1000) from--;
  while (to < list.length - 1 && Math.abs(time(list[to + 1]!) - time(list[to]!)) <= BRACKET_SECONDS * 1000) to++;
  const run = list.slice(from, to + 1);
  return run.length >= MIN_SHOTS ? run.slice(0, MAX_SHOTS) : list.slice(at, at + 3);
}

/** The merged photo's name: the first shot's, with "HDR". */
export function hdrName(first: string): string {
  const file = first.slice(first.indexOf('/') + 1).replace(/~\d+$/, '');
  const dot = file.lastIndexOf('.');
  return `${dot > 0 ? file.slice(0, dot) : file} HDR.png`;
}
