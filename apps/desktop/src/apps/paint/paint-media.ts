/**
 * Paint's natural media (docs/design/paint.md): oil that carries, mixes and stands up off the canvas, watercolor that
 * pools at its edges, and charcoal and pastel that catch on the paper. A stroke is worked out pixel by pixel in a
 * window of the picture and comes out as ordinary paint (color and alpha), so layers, masks, selections, undo and the
 * file treat it like any other stroke.
 */
import { within } from './paint-repeat';

/** What the brush is loaded with: `oil` (thick, bristled), `wash` (watercolor) or `dry` (charcoal, pastel, pencil). */
export type Medium = 'oil' | 'wash' | 'dry';
export const MEDIA: readonly Medium[] = ['oil', 'wash', 'dry'];

export interface MediaSettings {
  medium: Medium;
  /** The paint's strength, 0 to 1. */
  flow: number;
  /** How far the hairs stand apart, so the paint breaks into streaks as it runs out (0 to 1). */
  bristles: number;
  /** How much of the color already there the brush picks up and drags along; for a wash, how far its edge spreads. */
  mix: number;
  /** How thick the paint stands, lit from the top left (0 flat to 1). */
  body: number;
  /** How much the paper or canvas shows through (0 to 1). */
  paper: number;
}
export interface MediaPoint { x: number; y: number; width: number; pressure?: number }
export interface Window { x: number; y: number; w: number; h: number }

const clamp = (v: number, lo = 0, hi = 1): number => (v < lo ? lo : v > hi ? hi : v);
const smooth = (a: number, b: number, v: number): number => { const t = clamp((v - a) / (b - a)); return t * t * (3 - 2 * t); };

/** Numbers from a seed, the same each time. */
export function seeded(seed: number): () => number {
  let s = (Math.floor(seed) * 2654435761 + 1013904223) >>> 0;
  return () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = Math.imul(s ^ (s >>> 15), 1 | s);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** The side of the repeating squares that paper, canvas and pooling are read from (a power of two, for `at`). */
export const TILE = 512;
/** Soft noise that repeats every TILE pixels: `cells` bumps across. */
function bumps(cells: number, seed: number): Float32Array {
  const random = seeded(seed), grid = Float32Array.from({ length: cells * cells }, () => random());
  const out = new Float32Array(TILE * TILE);
  for (let y = 0; y < TILE; y++) {
    const gy = (y / TILE) * cells, j = Math.floor(gy), fy = smooth(0, 1, gy - j), j1 = (j + 1) % cells;
    for (let x = 0; x < TILE; x++) {
      const gx = (x / TILE) * cells, i = Math.floor(gx), fx = smooth(0, 1, gx - i), i1 = (i + 1) % cells;
      const a = grid[j * cells + i]! * (1 - fx) + grid[j * cells + i1]! * fx, b = grid[j1 * cells + i]! * (1 - fx) + grid[j1 * cells + i1]! * fx;
      out[y * TILE + x] = a * (1 - fy) + b * fy;
    }
  }
  return out;
}
/** The places of `v`'s numbers, smallest first; equal ones stay as they were. Sorted by their bits, a byte at a time: a quarter of a million of them hold up the first stroke otherwise. */
function inOrder(v: Float32Array): Uint32Array {
  const n = v.length, bits = new Uint32Array(Float32Array.from(v, (x) => x + 0).buffer);
  // As whole numbers, in the same order: negative ones run backward.
  for (let i = 0; i < n; i++) { const b = bits[i]!; bits[i] = b >>> 31 ? ~b : b | 0x80000000; }
  let from = Uint32Array.from({ length: n }, (_, i) => i), to = new Uint32Array(n);
  for (let shift = 0; shift < 32; shift += 8) {
    const starts = new Uint32Array(257);
    for (let i = 0; i < n; i++) starts[((bits[i]! >>> shift) & 255) + 1]!++;
    for (let k = 0; k < 256; k++) starts[k + 1]! += starts[k]!;
    for (let i = 0; i < n; i++) { const p = from[i]!; to[starts[(bits[p]! >>> shift) & 255]!++] = p; }
    [from, to] = [to, from];
  }
  return from;
}
/** Spread evenly from 0 to 1, so "a third of the paper shows" is a third whatever made it. */
export function even(v: Float32Array): Float32Array {
  const order = inOrder(v);
  const out = new Float32Array(v.length);
  for (let i = 0; i < order.length; i++) out[order[i]!] = i / (order.length - 1);
  return out;
}
const add = (parts: readonly [Float32Array, number][]): Float32Array => {
  const out = new Float32Array(TILE * TILE);
  for (const [v, by] of parts) for (let i = 0; i < out.length; i++) out[i] = out[i]! + v[i]! * by;
  return out;
};
const kept = new Map<string, Float32Array>();
const keep = (name: string, make: () => Float32Array): Float32Array => {
  let v = kept.get(name);
  if (!v) { v = make(); kept.set(name, v); }
  return v;
};
/** Rough paper: 1 at the tops, where dry color catches, 0 in the hollows. */
export const paperTile = (): Float32Array => keep('paper', () => even(add([[bumps(200, 3), 1], [bumps(100, 5), 0.9], [bumps(256, 9), 0.5], [bumps(24, 7), 0.25]])));
/** Linen: threads over and under each other, 1 where a thread is on top. */
export const canvasTile = (): Float32Array => keep('canvas', () => {
  const wobble = bumps(64, 11), fuzz = bumps(256, 13), out = new Float32Array(TILE * TILE), threads = (TILE / 4) * Math.PI;
  for (let y = 0; y < TILE; y++) {
    for (let x = 0; x < TILE; x++) {
      const i = y * TILE + x;
      const a = Math.sin((x / TILE) * threads), b = Math.sin((y / TILE) * threads);
      out[i] = a * b * 0.5 + Math.abs(a) * 0.2 + Math.abs(b) * 0.2 + wobble[i]! * 0.9 + fuzz[i]! * 0.5;
    }
  }
  return even(out);
});
/** Slow unevenness: where a wash pools, and where paint lies thicker. */
export const poolTile = (): Float32Array => keep('pool', () => add([[bumps(5, 17), 0.5], [bumps(11, 19), 0.3], [bumps(31, 23), 0.2]]));
/** Makes what a brush of `medium` reads from, so its first stroke does not wait for it. */
export function readyMedium(medium: Medium): void { if (medium === 'oil') canvasTile(); else paperTile(); poolTile(); }
const at = (tile: Float32Array, x: number, y: number): number => tile[(y & (TILE - 1)) * TILE + (x & (TILE - 1))]!;

/** One brush on the picture (symmetry paints with several at once): where it is, and what each hair carries. */
interface Head {
  x: number; y: number; r: number; pressure: number; dx: number; dy: number; moved: number; begun: boolean;
  /** Across the brush: each hair's reach, how long its paint lasts, its height, and its color now. */
  reach: Float32Array; lasts: Float32Array; rise: Float32Array; color: Float32Array; base: Float32Array;
}
/** Hairs across the brush. */
const HAIRS = 160;
/** The brush's length along the stroke, a share of its half-width: a flat brush, seen from its edge. */
const TIP = 0.3;

export class MediaStroke {
  /** The stroke as paint: RGBA of `window`, ready to lay over the layer. */
  readonly out: Uint8ClampedArray<ArrayBuffer>;
  /** Color laid (oil), and how much; how thick it stands; or how far inside the wash or rubbing each pixel is. */
  private readonly paint: Uint8ClampedArray;
  private readonly height: Float32Array;
  private heads: Head[] = [];
  /** The brush's widest reach so far. */
  private widest = 0.5;
  private readonly tooth: Float32Array;
  private readonly pool: Float32Array;

  /** `under` is the layer's own RGBA in the same window, for the colors an oil brush picks up. */
  constructor(readonly window: Window, readonly settings: MediaSettings, readonly color: readonly [number, number, number], readonly under: Uint8ClampedArray | null = null, readonly seed = 1, /** The window is a picture that repeats: what goes over an edge comes in at the other. */ readonly repeats = false) {
    const n = window.w * window.h;
    this.out = new Uint8ClampedArray(n * 4);
    this.paint = settings.medium === 'oil' ? new Uint8ClampedArray(n * 4) : new Uint8ClampedArray(0);
    this.height = new Float32Array(n);
    this.tooth = settings.medium === 'oil' ? canvasTile() : paperTile();
    this.pool = poolTile();
    // Paper and canvas fit a whole number of times into a picture that repeats, so they have no seam either.
    const fit = (size: number) => (repeats ? (Math.max(1, Math.round(size / TILE)) * TILE) / size : 1);
    this.across = fit(window.w); this.down = fit(window.h);
  }
  private readonly across: number;
  private readonly down: number;
  /** A place across or down the picture, from its own edge: round the other side when the picture repeats. */
  private col(x: number): number { const p = x - this.window.x; return this.repeats ? within(p, this.window.w) : p; }
  private row(y: number): number { const p = y - this.window.y; return this.repeats ? within(p, this.window.h) : p; }
  /** Where the paper is read for a place, and the slow unevenness, `k` times as fine. */
  private paperX(x: number, k = 1): number { return this.repeats ? Math.floor(this.col(x) * this.across) * k : x * k; }
  private paperY(y: number, k = 1): number { return this.repeats ? Math.floor(this.row(y) * this.down) * k : y * k; }
  /** A box kept inside the picture; one that repeats has no edges. */
  private kept(b: Box): Box {
    const W = this.window;
    return this.repeats ? b : { x0: Math.max(W.x, b.x0), y0: Math.max(W.y, b.y0), x1: Math.min(W.x + W.w - 1, b.x1), y1: Math.min(W.y + W.h - 1, b.y1) };
  }

  /** Begins again with nothing laid, for a shape redrawn as it is dragged. */
  clear(): void { this.out.fill(0); this.paint.fill(0); this.height.fill(0); this.heads = []; }

  private head(p: MediaPoint, which: number): Head {
    const random = seeded(this.seed * 31 + which);
    const reach = new Float32Array(HAIRS), lasts = new Float32Array(HAIRS), rise = new Float32Array(HAIRS), color = new Float32Array(HAIRS * 3);
    // Hairs clump: each is a little like its neighbors, with a few that stand apart.
    let slow = random();
    for (let i = 0; i < HAIRS; i++) {
      slow = slow * 0.72 + random() * 0.28;
      const own = clamp((slow - 0.5) * 2.1 + 0.5 + (random() - 0.5) * 0.5);
      reach[i] = own; lasts[i] = 0.35 + random() * 0.4 + own * 0.6; rise[i] = random() * 0.45 + own * 0.55;
      const tone = 1 + (own - 0.5) * 0.16 * this.settings.bristles + (random() - 0.5) * 0.05 * this.settings.bristles;
      for (let c = 0; c < 3; c++) color[i * 3 + c] = clamp(this.color[c]! * tone + (random() - 0.5) * 7 * this.settings.bristles, 0, 255);
    }
    return { x: p.x, y: p.y, r: p.width / 2, pressure: p.pressure ?? 1, dx: 1, dy: 0, moved: 0, begun: false, reach, lasts, rise, color, base: color.slice() };
  }

  /** The brush (number `which`, for symmetry) on to `p`. Returns what changed, in the picture's pixels. */
  to(p: MediaPoint, which = 0): Window | null { return this.develop(this.move(p, which)); }
  /** A whole stroke at once, made into color only when it is all there. */
  draw(points: readonly MediaPoint[]): Window | null {
    let box: Box | null = null;
    for (const p of points) box = join(box, this.move(p, 0));
    return this.develop(join(box, this.touchDown()));
  }

  private move(p: MediaPoint, which: number): Box | null {
    this.widest = Math.max(this.widest, p.width / 2);
    let H = this.heads[which];
    if (!H) {
      H = this.heads[which] = this.head(p, which);
      // An oil brush waits to know which way it goes; the others mark at a touch.
      if (this.settings.medium === 'oil') return null;
      return this.touch(H);
    }
    const dx = p.x - H.x, dy = p.y - H.y, length = Math.hypot(dx, dy);
    if (length < 0.05) { H.r = Math.max(H.r, p.width / 2); return null; }
    const oil = this.settings.medium === 'oil';
    if (oil) {
      if (!H.begun) { H.dx = dx / length; H.dy = dy / length; H.begun = true; }
    }
    const r0 = H.r, r1 = p.width / 2, p0 = H.pressure, p1 = p.pressure ?? 1;
    const step = Math.max(0.6, oil ? Math.min(r0, r1) * TIP * 0.5 : Math.min(r0, r1) * 0.12);
    const n = Math.max(1, Math.ceil(length / step)), x0 = H.x, y0 = H.y;
    let box: Box | null = null;
    for (let i = 1; i <= n; i++) {
      const t = i / n;
      H.x = x0 + dx * t; H.y = y0 + dy * t; H.r = r0 + (r1 - r0) * t; H.pressure = p0 + (p1 - p0) * t; H.moved += length / n;
      if (oil) {
        // The brush turns to follow the hand a little at a time, as hairs do.
        const turn = clamp((length / n) / (H.r * 0.5 + 1));
        const tx = H.dx + (dx / length - H.dx) * turn, ty = H.dy + (dy / length - H.dy) * turn, tl = Math.hypot(tx, ty) || 1;
        H.dx = tx / tl; H.dy = ty / tl;
        // Taking up color changes slowly, so every other step is often enough.
        if (i & 1) this.pick(H);
      }
      box = join(box, oil ? this.lay(H) : this.touch(H));
    }
    return box;
  }

  /** The brush lifted: a touch that never moved still leaves its mark. */
  end(): Window | null { return this.develop(this.touchDown()); }
  private touchDown(): Box | null {
    let box: Box | null = null;
    for (const H of this.heads) if (this.settings.medium === 'oil' && !H.begun) { H.begun = true; box = join(box, this.lay(H)); }
    return box;
  }

  /** Each hair takes up some of the color it is about to go over, and slowly goes back to its own. */
  private pick(H: Head): void {
    const { under, window: W, settings: S } = this;
    if (!under || S.mix <= 0) return;
    const by = S.mix * 0.13, back = 0.08;
    const fx = H.x + H.dx * H.r * TIP, fy = H.y + H.dy * H.r * TIP;
    for (let i = 0; i < HAIRS; i++) {
      const v = ((i + 0.5) / HAIRS) * 2 - 1;
      const x = this.col(Math.round(fx - H.dy * v * H.r)), y = this.row(Math.round(fy + H.dx * v * H.r)), k = i * 3;
      if (x >= 0 && y >= 0 && x < W.w && y < W.h) {
        const o = (y * W.w + x) * 4, take = by * (under[o + 3]! / 255);
        for (let c = 0; c < 3; c++) H.color[k + c] = H.color[k + c]! + (under[o + c]! - H.color[k + c]!) * take;
      }
      for (let c = 0; c < 3; c++) H.color[k + c] = H.color[k + c]! + (H.base[k + c]! - H.color[k + c]!) * back;
    }
  }

  /** Oil laid where the brush is: streaks across it, thinner as each hair runs dry, over the weave. */
  private lay(H: Head): Box | null {
    const { window: W, settings: S, paint, height } = this;
    const R = Math.max(0.5, H.r), T = Math.max(0.6, R * TIP);
    // Only as far as the brush's flat tip reaches each way.
    const ox = Math.abs(H.dx) * (T + 0.35) + Math.abs(H.dy) * R + 1, oy = Math.abs(H.dy) * (T + 0.35) + Math.abs(H.dx) * R + 1;
    const { x0, y0, x1, y1 } = this.kept({ x0: Math.floor(H.x - ox), y0: Math.floor(H.y - oy), x1: Math.ceil(H.x + ox), y1: Math.ceil(H.y + oy) });
    if (x1 < x0 || y1 < y0) return null;
    const gone = H.moved / (R * (5 + 22 * S.flow)), press = 0.35 + 0.65 * H.pressure;
    const thin = Math.min(1, R / 3), { reach: reaches, lasts: runs, rise: rises, color, dx: hx, dy: hy, x: cx, y: cy } = H;
    for (let y = y0; y <= y1; y++) {
      for (let x = x0; x <= x1; x++) {
        const rx = x + 0.5 - cx, ry = y + 0.5 - cy;
        const v = (ry * hx - rx * hy) / R;
        if (v <= -1 || v >= 1) continue;
        // The front of the brush is rounded, so a stroke begins and ends as a brush leaves it.
        const u = Math.abs(rx * hx + ry * hy) / (T * Math.sqrt(1 - v * v) + 0.35);
        if (u >= 1) continue;
        const lane = ((v + 1) / 2) * (HAIRS - 1), i = Math.floor(lane), f = lane - i, j = Math.min(HAIRS - 1, i + 1);
        const reach = reaches[i]! * (1 - f) + reaches[j]! * f, lasts = runs[i]! * (1 - f) + runs[j]! * f;
        const tooth = at(this.tooth, this.paperX(x), this.paperY(y));
        // What is left on this hair here, against how far it must reach to touch the canvas.
        const left = press * (1.25 - S.bristles * thin * (1 - reach) * 0.75) - (gone / lasts) * (0.25 + S.bristles * 0.75) - S.paper * (1 - tooth) * (0.45 + gone * 0.6);
        const cover = smooth(0.12, 0.42, left) * Math.min(1, (1 - Math.abs(v)) * R * 0.8) * Math.min(1, (1 - u) * T * 0.9 + 0.15);
        if (cover <= 0.004) continue;
        const o = this.row(y) * W.w + this.col(x), k = o * 4;
        const was = paint[k + 3]! / 255, by = was > 0 ? cover : 1;
        for (let c = 0; c < 3; c++) {
          const now = color[i * 3 + c]! * (1 - f) + color[j * 3 + c]! * f;
          paint[k + c] = paint[k + c]! + (now - paint[k + c]!) * by;
        }
        paint[k + 3] = Math.max(paint[k + 3]!, cover * 255);
        // Paint is pushed out to the sides and stands in ridges between the hairs.
        const rise = rises[i]! * (1 - f) + rises[j]! * f, side = v * v * v * v;
        const lift = (0.25 + rise * 0.75 * (0.5 + 0.5 * thin) + side * 0.45) * (0.7 + 0.6 * at(this.pool, this.paperX(x, 3), this.paperY(y, 3))) * Math.min(1, left + 0.25);
        height[o] = height[o]! + (lift - height[o]!) * cover;
      }
    }
    return { x0, y0, x1, y1 };
  }

  /** A wash or a rubbing where the brush is: how far inside it each pixel is, the most of any touch. */
  private touch(H: Head): Box | null {
    const { window: W, height, settings: S } = this;
    const R = Math.max(0.5, H.r), wash = S.medium === 'wash', out = Math.ceil(R + 1);
    const { x0, y0, x1, y1 } = this.kept({ x0: Math.floor(H.x - out), y0: Math.floor(H.y - out), x1: Math.ceil(H.x + out), y1: Math.ceil(H.y + out) });
    if (x1 < x0 || y1 < y0) return null;
    const press = 0.25 + 0.75 * H.pressure;
    for (let y = y0; y <= y1; y++) {
      for (let x = x0; x <= x1; x++) {
        const dx = x + 0.5 - H.x, dy = y + 0.5 - H.y, far = dx * dx + dy * dy;
        if (far >= R * R) continue;
        const d = Math.sqrt(far), o = this.row(y) * W.w + this.col(x);
        const v = wash ? R - d : press * Math.min(1, (1 - d / R) * (R < 6 ? 3 : 1.7));
        if (v > height[o]!) height[o] = v;
      }
    }
    return { x0, y0, x1, y1 };
  }

  /** The changed part made into color: oil lit from the top left, a wash dried, a rubbing caught on the paper. */
  private develop(box: Box | null): Window | null {
    if (!box) return null;
    const { window: W, settings: S, out, paint, height, color } = this;
    const { x0, y0, x1, y1 } = this.kept({ x0: box.x0 - 1, y0: box.y0 - 1, x1: box.x1 + 1, y1: box.y1 + 1 });
    // A small brush holds less water, so its edge wanders less.
    const spread = Math.min(2 + S.mix * 14, this.widest * 0.4), edge = Math.min(1.6 + S.mix * 1.4, Math.max(0.6, this.widest * 0.3));
    for (let y = y0; y <= y1; y++) {
      for (let x = x0; x <= x1; x++) {
        const px = this.col(x), py = this.row(y), o = py * W.w + px, k = o * 4;
        if (S.medium === 'oil') {
          const a = paint[k + 3]!;
          if (!a) { out[k + 3] = 0; continue; }
          const h = height[o]!;
          const turns = this.repeats, row = py * W.w, all = W.w * W.h;
          const l = px > 0 ? height[o - 1]! : turns ? height[row + W.w - 1]! : h, r = px < W.w - 1 ? height[o + 1]! : turns ? height[row]! : h;
          const t = py > 0 ? height[o - W.w]! : turns ? height[all - W.w + px]! : h, b = py < W.h - 1 ? height[o + W.w]! : turns ? height[px]! : h;
          const light = clamp((r - l + (b - t) * 1.2) * S.body * 0.75, -0.32, 0.5);
          for (let c = 0; c < 3; c++) out[k + c] = light < 0 ? paint[k + c]! * (1 + light * 0.8) : paint[k + c]! + (255 - paint[k + c]!) * light * 0.55 + paint[k + c]! * light * 0.15;
          out[k + 3] = a * (0.35 + 0.65 * Math.min(1, S.flow * 1.6));
          continue;
        }
        const inside = height[o]!;
        if (inside <= 0) { out[k + 3] = 0; continue; }
        const tooth = at(this.tooth, this.paperX(x), this.paperY(y));
        let alpha: number, tone = 0;
        if (S.medium === 'wash') {
          const pool = at(this.pool, this.paperX(x), this.paperY(y)), fine = at(this.pool, this.paperX(x, 5) + 90, this.paperY(y, 5) + 40);
          // The edge wanders with the paper; color gathers just inside it as the water dries.
          const deep = inside - (pool * 0.55 + fine * 0.45) * spread - (tooth - 0.5) * 1.2 * S.paper;
          const wet = smooth(0, edge, deep), rim = wet * Math.exp(-Math.max(0, deep - edge * 0.5) / (edge * 1.1));
          alpha = S.flow * (wet * (0.34 + (pool - 0.5) * 0.55) + rim * 0.34 + wet * S.paper * (0.5 - tooth) * 0.3);
          tone = (pool - 0.5) * 16;
        } else {
          alpha = smooth(0.02, 0.3, inside * (0.5 + S.flow * 0.6) - (1 - tooth) * S.paper) * (0.55 + 0.45 * S.flow) * Math.min(1, 0.55 + inside);
          tone = (tooth - 0.5) * 10 * S.paper;
        }
        for (let c = 0; c < 3; c++) out[k + c] = color[c]! + tone;
        out[k + 3] = alpha * 255;
      }
    }
    return { x: x0, y: y0, w: x1 - x0 + 1, h: y1 - y0 + 1 };
  }
}
interface Box { x0: number; y0: number; x1: number; y1: number }
const join = (a: Box | null, b: Box | null): Box | null => (!a ? b : !b ? a : { x0: Math.min(a.x0, b.x0), y0: Math.min(a.y0, b.y0), x1: Math.max(a.x1, b.x1), y1: Math.max(a.y1, b.y1) });

/** Lays `stroke` over `layer` (`width` pixels a row, straight alpha), at `alpha`: as the picture does, without a canvas. */
export function layOver(layer: Uint8ClampedArray, width: number, stroke: { window: Window; out: Uint8ClampedArray }, alpha = 1): void {
  const { window: W, out } = stroke;
  for (let y = 0; y < W.h; y++) {
    for (let x = 0; x < W.w; x++) {
      const k = (y * W.w + x) * 4, a = (out[k + 3]! / 255) * alpha;
      if (a <= 0) continue;
      const o = ((W.y + y) * width + W.x + x) * 4, b = layer[o + 3]! / 255, sum = a + b * (1 - a);
      for (let c = 0; c < 3; c++) layer[o + c] = (out[k + c]! * a + layer[o + c]! * b * (1 - a)) / sum;
      layer[o + 3] = sum * 255;
    }
  }
}
