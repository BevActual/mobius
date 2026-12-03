/**
 * Paint's smudge brush (docs/design/paint.md, round 6): the brush picks up the colour under it and drags it along the
 * stroke, as a finger through wet paint. Each dab lays what it carries over the layer, and then carries what is there
 * now, so the colour thins out the further it is pulled. Works on the layer's RGBA in place, colours premultiplied by
 * their alpha so see-through parts smear as see-through.
 */

export interface SmudgeDab { x: number; y: number; /** The dab's radius now (pressure can make it smaller). */ r: number }

/** What the brush carries: premultiplied RGBA, (2R + 1)² pixels round its centre. */
export interface Carried { R: number; px: Float32Array }

/** How much of a dab reaches `d` (0 at the centre, 1 at the edge): full inside the hard core, then easing to 0. */
export function falloff(d: number, hardness: number): number {
  if (d >= 1) return 0;
  const core = Math.min(0.98, Math.max(0, hardness / 100));
  if (d <= core) return 1;
  const t = (d - core) / (1 - core);
  return 1 - t * t * (3 - 2 * t);
}

/**
 * One dab of smudge at `dab` on `data` (`width` × `height` RGBA). `carried` is what the brush held from the dab before
 * (null on the first: it picks up what is there and lays nothing); `strength` 0 to 1 is how much of it is laid;
 * `inside`, when given, is how much each pixel may change (the selection's alpha, 0 to 255). Returns what the brush
 * carries on, and the box it changed (empty on the first).
 */
export function smudgeDab(data: Uint8ClampedArray, width: number, height: number, carried: Carried | null, dab: SmudgeDab, R: number, hardness: number, strength: number, inside?: Uint8ClampedArray | null): { carried: Carried; box: { x0: number; y0: number; x1: number; y1: number } | null } {
  const side = 2 * R + 1;
  const next: Carried = carried && carried.R === R ? carried : { R, px: new Float32Array(side * side * 4) };
  const cx = Math.round(dab.x), cy = Math.round(dab.y);
  const r = Math.max(0.5, Math.min(R, dab.r));
  let box: { x0: number; y0: number; x1: number; y1: number } | null = null;
  for (let j = -R; j <= R; j++) {
    const y = cy + j;
    if (y < 0 || y >= height) continue;
    for (let i = -R; i <= R; i++) {
      const x = cx + i;
      if (x < 0 || x >= width) continue;
      const o = (y * width + x) * 4, k = ((j + R) * side + (i + R)) * 4;
      const a = data[o + 3]! / 255;
      // The layer's colour here, premultiplied.
      const here = [data[o]! * a, data[o + 1]! * a, data[o + 2]! * a, a * 255];
      const m = carried ? falloff(Math.hypot(i, j) / r, hardness) * strength * (inside ? inside[o + 3]! / 255 : 1) : 0;
      if (m > 0) {
        const pa = carried!.px[k + 3]! * m + here[3]! * (1 - m);
        const out = [0, 1, 2].map((c) => carried!.px[k + c]! * m + here[c]! * (1 - m));
        data[o + 3] = Math.round(pa);
        for (let c = 0; c < 3; c++) data[o + c] = pa > 0 ? Math.round((out[c]! / pa) * 255) : 0;
        for (let c = 0; c < 3; c++) here[c] = out[c]!;
        here[3] = pa;
        if (!box) box = { x0: x, y0: y, x1: x, y1: y };
        else { box.x0 = Math.min(box.x0, x); box.y0 = Math.min(box.y0, y); box.x1 = Math.max(box.x1, x); box.y1 = Math.max(box.y1, y); }
      }
      // It carries on what is there now; outside the dab's reach it keeps what it held.
      if (!carried || Math.hypot(i, j) <= r) for (let c = 0; c < 4; c++) next.px[k + c] = here[c]!;
    }
  }
  return { carried: next, box };
}
