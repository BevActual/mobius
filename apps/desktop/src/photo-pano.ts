/**
 * Photo's Merge to Panorama (Lightroom's Photo Merge > Panorama, kept small): overlapping shots of a wide scene, taken
 * turning in one place, joined into one picture.
 *
 * 1. Each shot (made small and grey) gives its corners (Harris and Stephens, 1988), each described by 256 brightness
 *    comparisons around it (BRIEF: Calonder et al., 2010), read from a smoothed copy.
 * 2. Each shot's corners are matched with the next shot's (nearest by Hamming distance, kept only when clearly nearer
 *    than the second nearest and when matching back), and the move between them found with RANSAC (Fischler and
 *    Bolles, 1981): a shift on a cylinder, or a full perspective (a homography) when asked for.
 * 3. Each shot is drawn into the result through those moves, from the middle shot outwards, and where shots overlap
 *    they are blended by how far each pixel is from its shot's edge, so the seams fade.
 *
 * Cylindrical (the default) suits a turn of any width: straight up-and-down lines stay straight and the sides do not
 * stretch. Perspective keeps every straight line straight but stretches past about 120°.
 */
import type { Rgb } from './photo-hdr';

export type Projection = 'cylindrical' | 'perspective';
export const MIN_PANO = 2;
export const MAX_PANO = 12;
/** The longest side each shot is joined at, and the widest result. */
export const PANO_SHOT_MAX = 1600;
export const PANO_MAX_WIDTH = 12000;
/** The longest side corners are looked for at. */
const DETECT_MAX = 640;

/** A 3×3 matrix, row by row, taking a point in one shot to the other's. */
export type H = [number, number, number, number, number, number, number, number, number];
const IDENTITY: H = [1, 0, 0, 0, 1, 0, 0, 0, 1];

export function mul(a: H, b: H): H {
  const o = new Array(9).fill(0) as H;
  for (let r = 0; r < 3; r++) for (let c = 0; c < 3; c++) o[r * 3 + c] = a[r * 3]! * b[c]! + a[r * 3 + 1]! * b[3 + c]! + a[r * 3 + 2]! * b[6 + c]!;
  return o;
}
export function invert(m: H): H | null {
  const [a, b, c, d, e, f, g, h, i] = m;
  const A = e * i - f * h, B = -(d * i - f * g), C = d * h - e * g;
  const det = a * A + b * B + c * C;
  if (Math.abs(det) < 1e-12) return null;
  const k = 1 / det;
  return [A * k, -(b * i - c * h) * k, (b * f - c * e) * k, B * k, (a * i - c * g) * k, -(a * f - c * d) * k, C * k, -(a * h - b * g) * k, (a * e - b * d) * k];
}
export function apply(m: H, x: number, y: number): [number, number] {
  const w = m[6] * x + m[7] * y + m[8];
  return [(m[0] * x + m[1] * y + m[2]) / w, (m[3] * x + m[4] * y + m[5]) / w];
}

/** A grey copy, its longer side at most `max`, and the scale it was made at. */
function grey(p: Rgb, max: number): { w: number; h: number; g: Float32Array; scale: number } {
  const scale = Math.min(1, max / Math.max(p.w, p.h));
  const w = Math.max(1, Math.round(p.w * scale)), h = Math.max(1, Math.round(p.h * scale));
  const g = new Float32Array(w * h);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const sx = Math.min(p.w - 1, Math.floor(x / scale)), sy = Math.min(p.h - 1, Math.floor(y / scale));
    const i = (sy * p.w + sx) * 3;
    g[y * w + x] = 0.299 * p.data[i]! + 0.587 * p.data[i + 1]! + 0.114 * p.data[i + 2]!;
  }
  return { w, h, g, scale };
}

function boxBlur(src: Float32Array, w: number, h: number, r: number): Float32Array {
  const tmp = new Float32Array(w * h), out = new Float32Array(w * h);
  for (let y = 0; y < h; y++) {
    let s = 0;
    for (let x = -r; x <= r; x++) s += src[y * w + Math.min(w - 1, Math.max(0, x))]!;
    for (let x = 0; x < w; x++) {
      tmp[y * w + x] = s / (2 * r + 1);
      s += src[y * w + Math.min(w - 1, x + r + 1)]! - src[y * w + Math.max(0, x - r)]!;
    }
  }
  for (let x = 0; x < w; x++) {
    let s = 0;
    for (let y = -r; y <= r; y++) s += tmp[Math.min(h - 1, Math.max(0, y)) * w + x]!;
    for (let y = 0; y < h; y++) {
      out[y * w + x] = s / (2 * r + 1);
      s += tmp[Math.min(h - 1, y + r + 1) * w + x]! - tmp[Math.max(0, y - r) * w + x]!;
    }
  }
  return out;
}

/** The pairs of points each descriptor compares, the same every time (a fixed seed). */
const PATCH = 15;
const PAIRS: [number, number, number, number][] = (() => {
  let s = 0x2545f491;
  const rnd = () => { s ^= s << 13; s ^= s >>> 17; s ^= s << 5; return ((s >>> 0) / 0xffffffff); };
  const g = () => Math.max(-PATCH, Math.min(PATCH, Math.round((rnd() + rnd() + rnd() - 1.5) * PATCH * 0.9)));
  return Array.from({ length: 256 }, () => [g(), g(), g(), g()] as [number, number, number, number]);
})();

export interface Feature { x: number; y: number; d: Uint32Array }

/** Corners and their descriptors, at most `count`, spread over the picture. */
export function features(img: { w: number; h: number; g: Float32Array }, count = 600): Feature[] {
  const { w, h, g } = img;
  const ix = new Float32Array(w * h), iy = new Float32Array(w * h);
  for (let y = 1; y < h - 1; y++) for (let x = 1; x < w - 1; x++) {
    ix[y * w + x] = g[y * w + x + 1]! - g[y * w + x - 1]!;
    iy[y * w + x] = g[(y + 1) * w + x]! - g[(y - 1) * w + x]!;
  }
  const xx = new Float32Array(w * h), yy = new Float32Array(w * h), xy = new Float32Array(w * h);
  for (let i = 0; i < w * h; i++) { xx[i] = ix[i]! * ix[i]!; yy[i] = iy[i]! * iy[i]!; xy[i] = ix[i]! * iy[i]!; }
  const sxx = boxBlur(xx, w, h, 2), syy = boxBlur(yy, w, h, 2), sxy = boxBlur(xy, w, h, 2);
  const score = new Float32Array(w * h);
  for (let i = 0; i < w * h; i++) score[i] = sxx[i]! * syy[i]! - sxy[i]! * sxy[i]! - 0.04 * (sxx[i]! + syy[i]!) ** 2;
  // The strongest corner in each cell of a grid, so corners spread over the picture.
  const edge = PATCH + 2;
  const cells = Math.ceil(Math.sqrt(count * 1.5));
  const cw = Math.max(4, Math.floor((w - 2 * edge) / cells)), ch = Math.max(4, Math.floor((h - 2 * edge) / cells));
  const found: { x: number; y: number; s: number }[] = [];
  for (let cy = edge; cy + ch <= h - edge; cy += ch) for (let cx = edge; cx + cw <= w - edge; cx += cw) {
    let best = -1, bs = 1e-6;
    for (let y = cy; y < cy + ch; y++) for (let x = cx; x < cx + cw; x++) if (score[y * w + x]! > bs) { bs = score[y * w + x]!; best = y * w + x; }
    if (best >= 0) found.push({ x: best % w, y: Math.floor(best / w), s: bs });
  }
  found.sort((a, b) => b.s - a.s);
  const smooth = boxBlur(g, w, h, 2);
  return found.slice(0, count).map(({ x, y }) => {
    const d = new Uint32Array(8);
    PAIRS.forEach(([ax, ay, bx, by], k) => { if (smooth[(y + ay) * w + x + ax]! < smooth[(y + by) * w + x + bx]!) d[k >> 5]! |= 1 << (k & 31); });
    return { x, y, d };
  });
}

const popcount = (v: number) => { v -= (v >>> 1) & 0x55555555; v = (v & 0x33333333) + ((v >>> 2) & 0x33333333); return (((v + (v >>> 4)) & 0x0f0f0f0f) * 0x01010101) >>> 24; };
const hamming = (a: Uint32Array, b: Uint32Array) => { let n = 0; for (let i = 0; i < 8; i++) n += popcount(a[i]! ^ b[i]!); return n; };

/** Corners of `a` matched with corners of `b`: nearest, clearly nearer than the next, and matching back. */
export function matchFeatures(a: readonly Feature[], b: readonly Feature[]): [Feature, Feature][] {
  const best = (f: Feature, list: readonly Feature[]) => {
    let i1 = -1, d1 = 1e9, d2 = 1e9;
    list.forEach((g, i) => { const d = hamming(f.d, g.d); if (d < d1) { d2 = d1; d1 = d; i1 = i; } else if (d < d2) d2 = d; });
    return { i: i1, d1, d2 };
  };
  const out: [Feature, Feature][] = [];
  a.forEach((f, ia) => {
    const m = best(f, b);
    if (m.i < 0 || m.d1 > 64 || m.d1 > 0.8 * m.d2) return;
    if (best(b[m.i]!, a).i !== ia) return;
    out.push([f, b[m.i]!]);
  });
  return out;
}

/** A homography from four or more point pairs (direct linear transform, solved by Gaussian elimination with h9 = 1). */
export function homographyOf(pairs: readonly [number, number, number, number][]): H | null {
  // Least squares over all pairs: A·h = b for the 8 unknowns.
  const ata = Array.from({ length: 8 }, () => new Array(8).fill(0) as number[]);
  const atb = new Array(8).fill(0) as number[];
  for (const [x, y, u, v] of pairs) {
    const rows: [number[], number][] = [[[x, y, 1, 0, 0, 0, -u * x, -u * y], u], [[0, 0, 0, x, y, 1, -v * x, -v * y], v]];
    for (const [r, t] of rows) for (let i = 0; i < 8; i++) { atb[i]! += r[i]! * t; for (let j = 0; j < 8; j++) ata[i]![j]! += r[i]! * r[j]!; }
  }
  const m = ata.map((r, i) => [...r, atb[i]!]);
  for (let c = 0; c < 8; c++) {
    let p = c;
    for (let r = c + 1; r < 8; r++) if (Math.abs(m[r]![c]!) > Math.abs(m[p]![c]!)) p = r;
    if (Math.abs(m[p]![c]!) < 1e-10) return null;
    [m[c], m[p]] = [m[p]!, m[c]!];
    for (let r = 0; r < 8; r++) {
      if (r === c) continue;
      const f = m[r]![c]! / m[c]![c]!;
      for (let k = c; k < 9; k++) m[r]![k]! -= f * m[c]![k]!;
    }
  }
  const h = m.map((r, i) => r[8]! / r[i]!);
  return [h[0]!, h[1]!, h[2]!, h[3]!, h[4]!, h[5]!, h[6]!, h[7]!, 1];
}

/**
 * The move taking `b`'s points to `a`'s, by RANSAC over the matches: a shift (cylindrical) or a homography. Null when
 * too few matches agree, which means the shots do not overlap (or not enough to tell).
 */
export function estimate(pairs: readonly [number, number, number, number][], kind: Projection, threshold = 3): { h: H; inliers: number } | null {
  // Each pair is [x, y] in b and [u, v] in a.
  const pts = pairs;
  const need = kind === 'perspective' ? 4 : 1;
  if (pts.length < 8) return null;
  let s = 12345;
  const rnd = (n: number) => { s = (s * 1103515245 + 12345) & 0x7fffffff; return s % n; };
  const fit = (sample: readonly [number, number, number, number][]): H | null => {
    if (kind === 'perspective') return homographyOf(sample);
    const dx = sample.reduce((t, [x, , u]) => t + u - x, 0) / sample.length, dy = sample.reduce((t, [, y, , v]) => t + v - y, 0) / sample.length;
    return [1, 0, dx, 0, 1, dy, 0, 0, 1];
  };
  const agree = (h: H) => pts.filter(([x, y, u, v]) => { const [px, py] = apply(h, x, y); return Math.hypot(px - u, py - v) < threshold; });
  let best: (readonly [number, number, number, number])[] = [];
  for (let it = 0; it < (kind === 'perspective' ? 1500 : 300); it++) {
    const sample = Array.from({ length: need }, () => pts[rnd(pts.length)]!);
    const h = fit(sample);
    if (!h) continue;
    const ok = agree(h);
    if (ok.length > best.length) best = ok;
  }
  if (best.length < Math.max(8, need * 2)) return null;
  const h = fit(best as [number, number, number, number][]);
  return h ? { h, inliers: best.length } : null;
}

/** Where a point of a shot (w×h) lands on a cylinder of focal length `f`, centred as the shot is. */
export function onCylinder(x: number, y: number, w: number, h: number, f: number): [number, number] {
  const dx = x - w / 2;
  return [f * Math.atan(dx / f) + w / 2, (f * (y - h / 2)) / Math.hypot(dx, f) + h / 2];
}

/** A shot drawn onto a cylinder of focal length `f` (pixels), centred: what it looks like turning in place. */
export function toCylinder(p: Rgb, f: number): Rgb {
  const { w, h, data } = p;
  const out = new Float32Array(w * h * 4);
  const cx = w / 2, cy = h / 2;
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const theta = (x - cx) / f;
    const sx = f * Math.tan(theta) + cx, sy = (y - cy) / Math.cos(theta) + cy;
    const o = (y * w + x) * 4;
    if (sx < 0 || sy < 0 || sx > w - 1 || sy > h - 1) continue;
    const s = sample(data, w, h, sx, sy);
    out[o] = s[0]; out[o + 1] = s[1]; out[o + 2] = s[2]; out[o + 3] = 1;
  }
  return { w, h, data: out, alpha: true } as Rgb & { alpha: true };
}

function sample(data: Float32Array, w: number, h: number, x: number, y: number, ch = 3): [number, number, number, number] {
  const x0 = Math.floor(x), y0 = Math.floor(y), x1 = Math.min(w - 1, x0 + 1), y1 = Math.min(h - 1, y0 + 1), fx = x - x0, fy = y - y0;
  const at = (xx: number, yy: number, c: number) => data[(yy * w + xx) * ch + c]!;
  const mix = (c: number) => (at(x0, y0, c) * (1 - fx) + at(x1, y0, c) * fx) * (1 - fy) + (at(x0, y1, c) * (1 - fx) + at(x1, y1, c) * fx) * fy;
  return [mix(0), mix(1), mix(2), ch === 4 ? mix(3) : 1];
}

/** Focal length in pixels, as a phone's or a 35 mm-like lens has it: about the picture's longer side. */
export const focal = (s: { w: number; h: number }) => Math.max(s.w, s.h);

/** The result: RGBA (alpha 0 where no shot reached), and where each shot went. */
export interface Panorama { w: number; h: number; rgba: Float32Array; placed: H[] }

/**
 * Joins the shots, left to right (or in the order given). Throws with a line a person can read when two neighbours
 * cannot be matched.
 */
export function stitch(shots: readonly Rgb[], projection: Projection = 'cylindrical'): Panorama {
  if (shots.length < MIN_PANO) throw new Error(`Choose at least ${MIN_PANO} shots.`);
  const prepared = shots.map((s) => (projection === 'cylindrical' ? { pic: toCylinder(s, focal(s)), ch: 4 } : { pic: s, ch: 3 }));
  // Corners are found on the shots as taken (a cylinder's curved edges would look like corners), then moved onto it.
  const greys = shots.map((p) => grey(p, DETECT_MAX));
  const feats = greys.map((g) => features(g));
  const at = (i: number, f: Feature): [number, number] => {
    const x = f.x / greys[i]!.scale, y = f.y / greys[i]!.scale;
    return projection === 'cylindrical' ? onCylinder(x, y, shots[i]!.w, shots[i]!.h, focal(shots[i]!)) : [x, y];
  };
  // Each shot's move to the one before it, at full size.
  const steps: H[] = [IDENTITY];
  for (let i = 1; i < shots.length; i++) {
    const pairs = matchFeatures(feats[i - 1]!, feats[i]!).map(([p, q]) => [...at(i, q), ...at(i - 1, p)] as [number, number, number, number]);
    const found = estimate(pairs, projection, 3 / greys[i]!.scale);
    if (!found) throw new Error(`Shots ${i} and ${i + 1} do not overlap enough to be joined. Shots need about a third in common.`);
    steps.push(found.h);
  }
  // Each shot into the first's frame, then all into the middle shot's, so the stretch is shared both ways.
  const toFirst: H[] = [];
  steps.forEach((s, i) => toFirst.push(i === 0 ? IDENTITY : mul(toFirst[i - 1]!, s)));
  const mid = Math.floor(shots.length / 2);
  const back = invert(toFirst[mid]!) ?? IDENTITY;
  let placed = toFirst.map((m) => mul(back, m));
  // The bounds of all the shots' corners.
  let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
  // A shot's outline in its own frame: its corners and edge middles (on a cylinder they bow in).
  const outline = (i: number): [number, number][] => {
    const { w, h } = shots[i]!;
    const pts: [number, number][] = [[0, 0], [w / 2, 0], [w, 0], [0, h / 2], [w, h / 2], [0, h], [w / 2, h], [w, h]];
    return projection === 'cylindrical' ? pts.map(([x, y]) => onCylinder(x, y, w, h, focal(shots[i]!))) : pts;
  };
  placed.forEach((m, i) => {
    for (const [x, y] of outline(i)) {
      const [u, v] = apply(m, x, y);
      minX = Math.min(minX, u); minY = Math.min(minY, v); maxX = Math.max(maxX, u); maxY = Math.max(maxY, v);
    }
  });
  if (!Number.isFinite(minX) || maxX - minX > PANO_MAX_WIDTH * 4) throw new Error('These shots could not be joined into one picture. Try Cylindrical, or fewer shots.');
  const fit = Math.min(1, PANO_MAX_WIDTH / (maxX - minX), PANO_MAX_WIDTH / (maxY - minY));
  const shift: H = [fit, 0, -minX * fit, 0, fit, -minY * fit, 0, 0, 1];
  placed = placed.map((m) => mul(shift, m));
  const W = Math.max(1, Math.ceil((maxX - minX) * fit)), Hh = Math.max(1, Math.ceil((maxY - minY) * fit));
  const acc = new Float32Array(W * Hh * 4);
  prepared.forEach(({ pic, ch }, i) => {
    const inv = invert(placed[i]!);
    if (!inv) return;
    const { w, h } = pic;
    // Only the box this shot covers is visited.
    let bx0 = Infinity, by0 = Infinity, bx1 = -Infinity, by1 = -Infinity;
    for (const [x, y] of outline(i)) {
      const [u, v] = apply(placed[i]!, x, y);
      bx0 = Math.min(bx0, u); by0 = Math.min(by0, v); bx1 = Math.max(bx1, u); by1 = Math.max(by1, v);
    }
    for (let y = Math.max(0, Math.floor(by0)); y < Math.min(Hh, Math.ceil(by1)); y++) {
      for (let x = Math.max(0, Math.floor(bx0)); x < Math.min(W, Math.ceil(bx1)); x++) {
        const [sx, sy] = apply(inv, x + 0.5, y + 0.5);
        if (sx < 0 || sy < 0 || sx > w - 1 || sy > h - 1) continue;
        const c = sample(pic.data, w, h, sx, sy, ch);
        if (c[3] < 0.999) continue;
        // Weighed by how far in from its shot's edge (as taken, before the cylinder), so overlaps fade from one
        // shot to the next.
        let ex = sx, ey = sy;
        if (ch === 4) { const t = (sx - w / 2) / focal(shots[i]!); ex = focal(shots[i]!) * Math.tan(t) + w / 2; ey = (sy - h / 2) / Math.cos(t) + h / 2; }
        const wgt = Math.max(1e-3, Math.min(ex, w - 1 - ex) / w) * Math.max(1e-3, Math.min(ey, h - 1 - ey) / h);
        const o = (y * W + x) * 4;
        acc[o]! += c[0] * wgt; acc[o + 1]! += c[1] * wgt; acc[o + 2]! += c[2] * wgt; acc[o + 3]! += wgt;
      }
    }
  });
  const rgba = new Float32Array(W * Hh * 4);
  for (let i = 0; i < W * Hh; i++) {
    const a = acc[i * 4 + 3]!;
    if (a <= 0) continue;
    rgba[i * 4] = acc[i * 4]! / a; rgba[i * 4 + 1] = acc[i * 4 + 1]! / a; rgba[i * 4 + 2] = acc[i * 4 + 2]! / a; rgba[i * 4 + 3] = 1;
  }
  return { w: W, h: Hh, rgba, placed };
}

/**
 * The largest box inside the covered part (Auto crop), so the edges have no empty corners: found on a small copy of
 * the coverage with the largest rectangle under a histogram, row by row.
 */
export function coveredBox(p: Panorama): { x: number; y: number; w: number; h: number } {
  const step = Math.max(1, Math.floor(Math.max(p.w, p.h) / 800));
  const cw = Math.ceil(p.w / step), chh = Math.ceil(p.h / step);
  const heights = new Int32Array(cw);
  let best = { area: 0, x: 0, y: 0, w: p.w, h: p.h };
  for (let y = 0; y < chh; y++) {
    for (let x = 0; x < cw; x++) heights[x] = p.rgba[((Math.min(p.h - 1, y * step) * p.w) + Math.min(p.w - 1, x * step)) * 4 + 3]! > 0 ? heights[x]! + 1 : 0;
    const stack: number[] = [];
    for (let x = 0; x <= cw; x++) {
      const hh = x === cw ? 0 : heights[x]!;
      while (stack.length && heights[stack.at(-1)!]! >= hh) {
        const top = stack.pop()!;
        const height = heights[top]!;
        const left = stack.length ? stack.at(-1)! + 1 : 0;
        const area = height * (x - left);
        if (area > best.area) best = { area, x: left * step, y: (y - height + 1) * step, w: (x - left) * step, h: height * step };
      }
      stack.push(x);
    }
  }
  // One step in from each side, as the small copy rounds.
  const x = Math.min(p.w - 1, best.x + step), y = Math.min(p.h - 1, best.y + step);
  return { x, y, w: Math.max(1, Math.min(p.w - x, best.w - 2 * step)), h: Math.max(1, Math.min(p.h - y, best.h - 2 * step)) };
}

/** RGBA bytes of a box of the result (all of it when none is given); uncovered parts are transparent. */
export function panoBytes(p: Panorama, box = { x: 0, y: 0, w: p.w, h: p.h }): Uint8ClampedArray<ArrayBuffer> {
  const out = new Uint8ClampedArray(box.w * box.h * 4);
  for (let y = 0; y < box.h; y++) for (let x = 0; x < box.w; x++) {
    const i = ((y + box.y) * p.w + x + box.x) * 4, o = (y * box.w + x) * 4;
    out[o] = Math.round(p.rgba[i]! * 255); out[o + 1] = Math.round(p.rgba[i + 1]! * 255); out[o + 2] = Math.round(p.rgba[i + 2]! * 255); out[o + 3] = Math.round(p.rgba[i + 3]! * 255);
  }
  return out;
}

/** The joined photo's name: the first shot's, with "Panorama". */
export function panoName(first: string): string {
  const file = first.slice(first.indexOf('/') + 1).replace(/~\d+$/, '');
  const dot = file.lastIndexOf('.');
  return `${dot > 0 ? file.slice(0, dot) : file} Panorama.png`;
}
