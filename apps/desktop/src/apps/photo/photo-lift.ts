/**
 * Lifting the subject out of a photo: where the small model says the subject is, made to follow the picture's own
 * edges, and the subject on its own with everything round it see-through. Plain arithmetic over pixels, so it is tested
 * without a window; PhotoLift.tsx shows it.
 */

/** The average of `v` in a square of `r` pixels each way round every pixel, in two passes however large `r` is. */
export function boxBlur(v: Float32Array, w: number, h: number, r: number): Float32Array {
  const across = new Float32Array(v.length), out = new Float32Array(v.length);
  for (let y = 0; y < h; y++) {
    const row = y * w;
    let sum = 0;
    for (let x = 0; x < Math.min(r, w); x++) sum += v[row + x]!;
    for (let x = 0; x < w; x++) {
      if (x + r < w) sum += v[row + x + r]!;
      if (x - r - 1 >= 0) sum -= v[row + x - r - 1]!;
      across[row + x] = sum / (Math.min(w - 1, x + r) - Math.max(0, x - r) + 1);
    }
  }
  const sums = new Float64Array(w);
  for (let y = 0; y < Math.min(r, h); y++) for (let x = 0; x < w; x++) sums[x]! += across[y * w + x]!;
  for (let y = 0; y < h; y++) {
    const add = y + r < h ? (y + r) * w : -1, drop = y - r - 1 >= 0 ? (y - r - 1) * w : -1;
    const n = Math.min(h - 1, y + r) - Math.max(0, y - r) + 1;
    for (let x = 0; x < w; x++) {
      if (add >= 0) sums[x]! += across[add + x]!;
      if (drop >= 0) sums[x]! -= across[drop + x]!;
      out[y * w + x] = sums[x]! / n;
    }
  }
  return out;
}

const smooth = (a: number, b: number, v: number) => { const t = Math.min(1, Math.max(0, (v - a) / (b - a))); return t * t * (3 - 2 * t); };

/** Only the pieces of a mask that belong to the subject: the largest, and any other at least a tenth its size. The
 *  model's stray flecks go. Changes `mask` in place. */
export function dropFlecks(mask: Float32Array, w: number, h: number): Float32Array {
  const piece = new Int32Array(mask.length);
  const sizes = [0];
  const stack: number[] = [];
  for (let start = 0; start < mask.length; start++) {
    if (piece[start] || mask[start]! < 0.25) continue;
    const id = sizes.length;
    let n = 0;
    piece[start] = id;
    stack.push(start);
    while (stack.length) {
      const i = stack.pop()!;
      n++;
      const x = i % w;
      for (const j of [x > 0 ? i - 1 : -1, x < w - 1 ? i + 1 : -1, i - w, i + w]) {
        if (j < 0 || j >= mask.length || piece[j] || mask[j]! < 0.25) continue;
        piece[j] = id;
        stack.push(j);
      }
    }
    sizes.push(n);
  }
  const least = Math.max(...sizes) / 10;
  // The faint edge round a piece has no number of its own: it goes with whatever is near it.
  const kept = Float32Array.from(piece, (id) => (id && sizes[id]! >= least ? 1 : 0));
  const near = boxBlur(kept, w, h, Math.max(2, Math.round(Math.max(w, h) / 80)));
  for (let i = 0; i < mask.length; i++) if (!near[i] || (piece[i] && !kept[i])) mask[i] = 0;
  return mask;
}

/**
 * The model's soft outline, which knows the picture only 320 pixels across, made to follow the edges in the picture
 * itself (a guided filter: within each small square the mask is a straight line of the brightness), then made firm.
 * `rgba` and `mask` (0 to 1) are both `w` × `h`.
 */
export function followEdges(rgba: Uint8ClampedArray, mask: Float32Array, w: number, h: number): Float32Array {
  const r = Math.max(2, Math.round(Math.max(w, h) / 110));
  const n = w * h;
  const out = new Float32Array(n);
  // Each of red, green and blue is a guide of its own, and the one the mask follows best here counts most: a red cup on
  // a brown table has no edge in its brightness alone.
  const weight = new Float32Array(n);
  const meanP = boxBlur(mask, w, h, r);
  for (let c = 0; c < 3; c++) {
    const g = new Float32Array(n), gg = new Float32Array(n), gp = new Float32Array(n);
    for (let i = 0; i < n; i++) { const v = rgba[i * 4 + c]! / 255; g[i] = v; gg[i] = v * v; gp[i] = v * mask[i]!; }
    const mg = boxBlur(g, w, h, r), mgg = boxBlur(gg, w, h, r), mgp = boxBlur(gp, w, h, r);
    const a = new Float32Array(n), b = new Float32Array(n), said = new Float32Array(n);
    for (let i = 0; i < n; i++) {
      const cov = mgp[i]! - mg[i]! * meanP[i]!, vary = mgg[i]! - mg[i]! * mg[i]!;
      a[i] = cov / (vary + 4e-4);
      b[i] = meanP[i]! - a[i]! * mg[i]!;
      said[i] = (cov * cov) / (vary + 4e-4) + 1e-6;
    }
    const ma = boxBlur(a, w, h, r), mb = boxBlur(b, w, h, r), ms = boxBlur(said, w, h, r);
    for (let i = 0; i < n; i++) { const s = ms[i]!; out[i]! += (ma[i]! * g[i]! + mb[i]!) * s; weight[i]! += s; }
  }
  for (let i = 0; i < n; i++) out[i] = smooth(0.12, 0.88, out[i]! / weight[i]!);
  return dropFlecks(out, w, h);
}

export interface Box { x: number; y: number; w: number; h: number }
/** The box the subject stands in; null when next to nothing was found, or nearly all of the picture was. */
export function subjectBox(mask: Float32Array, w: number, h: number): Box | null {
  let x0 = w, y0 = h, x1 = -1, y1 = -1, much = 0;
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const v = mask[y * w + x]!;
    much += v;
    if (v < 0.05) continue;
    if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y;
  }
  const share = much / (w * h);
  return x1 < 0 || share < 0.004 || share > 0.97 ? null : { x: x0, y: y0, w: x1 - x0 + 1, h: y1 - y0 + 1 };
}

/** The mask read at another size, between its values. */
export function stretch(mask: Float32Array, w: number, h: number, toW: number, toH: number): Float32Array {
  const out = new Float32Array(toW * toH);
  for (let y = 0; y < toH; y++) {
    const fy = Math.min(h - 1, Math.max(0, ((y + 0.5) * h) / toH - 0.5)), y0 = Math.floor(fy), y1 = Math.min(h - 1, y0 + 1), ty = fy - y0;
    for (let x = 0; x < toW; x++) {
      const fx = Math.min(w - 1, Math.max(0, ((x + 0.5) * w) / toW - 0.5)), x0 = Math.floor(fx), x1 = Math.min(w - 1, x0 + 1), tx = fx - x0;
      const top = mask[y0 * w + x0]! + (mask[y0 * w + x1]! - mask[y0 * w + x0]!) * tx;
      const bottom = mask[y1 * w + x0]! + (mask[y1 * w + x1]! - mask[y1 * w + x0]!) * tx;
      out[y * toW + x] = top + (bottom - top) * ty;
    }
  }
  return out;
}

/**
 * Everything but the subject made see-through. Along its edge a pixel is part subject, part what was behind: there the
 * color is taken from the subject just inside, so no rim of the old background comes along. Changes `rgba` in place.
 */
export function cutOut(rgba: Uint8ClampedArray, mask: Float32Array, w: number, h: number): Uint8ClampedArray {
  const n = w * h, r = Math.max(2, Math.round(Math.max(w, h) / 200));
  const solid = Float32Array.from(mask, (v) => (v > 0.96 ? 1 : 0));
  const inside = boxBlur(solid, w, h, r);
  for (let c = 0; c < 3; c++) {
    const own = new Float32Array(n);
    for (let i = 0; i < n; i++) own[i] = rgba[i * 4 + c]! * solid[i]!;
    const near = boxBlur(own, w, h, r);
    for (let i = 0; i < n; i++) {
      const m = mask[i]!;
      if (m <= 0 || m > 0.96 || inside[i]! < 0.02) continue;
      rgba[i * 4 + c] = rgba[i * 4 + c]! * m + (near[i]! / inside[i]!) * (1 - m);
    }
  }
  for (let i = 0; i < n; i++) rgba[i * 4 + 3] = Math.round(rgba[i * 4 + 3]! * mask[i]!);
  return rgba;
}
