/**
 * Paint's "Turn into a painting" (docs/design/paint.md): a picture painted again with real strokes of a real brush, as
 * a painter would: a loose ground first, then smaller and smaller strokes where the picture asks for them, each one
 * following the shapes under it. It works out a few strokes at a time, so it can be watched, and stopped.
 */
import { layOver, MediaStroke, seeded, type MediaPoint, type MediaSettings, type Window } from './paint-media';

/** What it can be painted with: a brush for each, and how it paints. */
export type PaintingStyle = 'oil' | 'watercolor' | 'pastel';
export const PAINTING_STYLES: readonly { value: PaintingStyle; label: string }[] = [{ value: 'oil', label: 'Oil' }, { value: 'watercolor', label: 'Watercolor' }, { value: 'pastel', label: 'Pastel' }];
const STYLE: Record<PaintingStyle, { brush: MediaSettings; /** How far a color may be off before it is painted over, and how much stronger the colors are than the picture's. */ off: number; vivid: number; long: number }> = {
  oil: { brush: { medium: 'oil', flow: 1, bristles: 0.55, mix: 0.22, body: 0.5, paper: 0.12 }, off: 24, vivid: 1.06, long: 7 },
  watercolor: { brush: { medium: 'wash', flow: 0.95, bristles: 0, mix: 0.3, body: 0, paper: 0.5 }, off: 30, vivid: 1.25, long: 6 },
  pastel: { brush: { medium: 'dry', flow: 0.8, bristles: 0, mix: 0, body: 0, paper: 0.7 }, off: 26, vivid: 1.15, long: 6 },
};

/** The picture as the painter sees it: small enough to think with, `scale` of its size. */
interface Seen { w: number; h: number; scale: number; rgb: Float32Array }
const THINK = 1100;
function see(data: Uint8ClampedArray, width: number, height: number): Seen {
  const scale = Math.min(1, THINK / Math.max(width, height)), w = Math.max(1, Math.round(width * scale)), h = Math.max(1, Math.round(height * scale));
  const rgb = new Float32Array(w * h * 3);
  for (let y = 0; y < h; y++) {
    const y0 = Math.floor((y * height) / h), y1 = Math.max(y0 + 1, Math.floor(((y + 1) * height) / h));
    for (let x = 0; x < w; x++) {
      const x0 = Math.floor((x * width) / w), x1 = Math.max(x0 + 1, Math.floor(((x + 1) * width) / w));
      let r = 0, g = 0, b = 0, n = 0;
      for (let j = y0; j < y1; j++) for (let i = x0; i < x1; i++) {
        const o = (j * width + i) * 4, a = data[o + 3]! / 255;
        // See-through parts are the white of the paper.
        r += data[o]! * a + 255 * (1 - a); g += data[o + 1]! * a + 255 * (1 - a); b += data[o + 2]! * a + 255 * (1 - a); n++;
      }
      const k = (y * w + x) * 3;
      rgb[k] = r / n; rgb[k + 1] = g / n; rgb[k + 2] = b / n;
    }
  }
  return { w, h, scale, rgb };
}
/** Blurred by `r` pixels (three box passes a side, near enough to a Gaussian), `ch` numbers a pixel. */
export function blurred(from: Float32Array, w: number, h: number, ch: number, r: number): Float32Array {
  let a = from.slice(), b = new Float32Array(from.length);
  const R = Math.max(0, Math.round(r));
  if (!R) return a;
  const pass = (stride: number, count: number, lineStride: number, lines: number) => {
    for (let l = 0; l < lines; l++) for (let c = 0; c < ch; c++) {
      const base = l * lineStride + c, read = (i: number) => a[base + Math.min(count - 1, Math.max(0, i)) * stride]!;
      let sum = 0;
      for (let i = -R; i <= R; i++) sum += read(i);
      for (let i = 0; i < count; i++) { b[base + i * stride] = sum / (2 * R + 1); sum += read(i + R + 1) - read(i - R); }
    }
    [a, b] = [b, a];
  };
  for (let n = 0; n < 2; n++) { pass(ch, w, w * ch, h); pass(w * ch, h, ch, w); }
  return a;
}
/** Which way the shapes run at each pixel: along edges, smoothed so flat places follow their neighbors. */
export function flowOf(rgb: Float32Array, w: number, h: number, soft: number): { x: Float32Array; y: Float32Array } {
  const n = w * h, lum = new Float32Array(n), t = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) lum[i] = rgb[i * 3]! * 0.3 + rgb[i * 3 + 1]! * 0.59 + rgb[i * 3 + 2]! * 0.11;
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const i = y * w + x;
    const gx = lum[y * w + Math.min(w - 1, x + 1)]! - lum[y * w + Math.max(0, x - 1)]!, gy = lum[Math.min(h - 1, y + 1) * w + x]! - lum[Math.max(0, y - 1) * w + x]!;
    t[i * 3] = gx * gx; t[i * 3 + 1] = gy * gy; t[i * 3 + 2] = gx * gy;
  }
  const s = blurred(t, w, h, 3, soft), X = new Float32Array(n), Y = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    // The direction the light changes least in.
    const angle = 0.5 * Math.atan2(2 * s[i * 3 + 2]!, s[i * 3]! - s[i * 3 + 1]!) + Math.PI / 2;
    X[i] = Math.cos(angle); Y[i] = Math.sin(angle);
  }
  return { x: X, y: Y };
}

/** How far apart two colors are, from their differences. */
const apart = (r: number, g: number, b: number): number => Math.sqrt(r * r + g * g + b * b);

export interface PaintingOptions {
  style: PaintingStyle;
  /** 0 (broad and loose) to 1 (fine): how small the last strokes are. */
  detail: number;
  /** The widest brush, a share of the picture's shorter side. */
  widest?: number;
  seed?: number;
}
interface Planned { points: MediaPoint[]; color: [number, number, number] }

/** A painting being made. Each `next` lays strokes until its time is up; `layer` is the painting so far. */
export class Painting {
  readonly layer: Uint8ClampedArray;
  private readonly seen: Seen;
  /** Each round's brush, widest first. */
  readonly sizes: readonly number[];
  private readonly random: () => number;
  private round = -1;
  private queue: Planned[] = [];
  private roundLength = 0;
  /** How many strokes it has laid. */
  strokes = 0;

  constructor(picture: Uint8ClampedArray, readonly width: number, readonly height: number, readonly options: PaintingOptions) {
    this.layer = new Uint8ClampedArray(width * height * 4);
    this.seen = see(picture, width, height);
    stronger(this.seen.rgb, STYLE[options.style].vivid);
    if (options.style === 'watercolor') {
      // Washes on white paper, which keeps the whole picture light.
      this.layer.fill(255);
      for (let i = 0; i < this.seen.rgb.length; i++) this.seen.rgb[i] = 255 - (255 - this.seen.rgb[i]!) * 0.88;
    } else {
      // A toned ground, the picture's own middle color, so nothing bare shows between the strokes.
      const { rgb } = this.seen, sum = [0, 0, 0];
      for (let i = 0; i < rgb.length; i++) sum[i % 3] = sum[i % 3]! + rgb[i]! / (rgb.length / 3);
      for (let i = 0; i < this.layer.length; i += 4) { this.layer[i] = sum[0]!; this.layer[i + 1] = sum[1]!; this.layer[i + 2] = sum[2]!; this.layer[i + 3] = 255; }
    }
    this.random = seeded(options.seed ?? 1);
    const short = Math.min(width, height), widest = short * (options.widest ?? (options.style === 'watercolor' ? 0.085 : 0.13)), finest = Math.max(2.5, short * (0.022 - 0.0185 * Math.min(1, Math.max(0, options.detail))));
    const n = Math.max(2, Math.min(options.style === 'watercolor' ? 5 : 7, Math.round(Math.log(widest / finest) / Math.log(1.85)) + 1));
    this.sizes = Array.from({ length: n }, (_, i) => widest * (finest / widest) ** (i / (n - 1)));
  }

  /** How far along it is, 0 to 1 (each round of smaller strokes counts for more, as it takes longer). */
  get progress(): number {
    if (this.done) return 1;
    const weigh = (i: number) => 1.9 ** i, all = this.sizes.reduce((t, _, i) => t + weigh(i), 0);
    let at = 0;
    for (let i = 0; i < this.round; i++) at += weigh(i);
    return this.round < 0 ? 0 : (at + weigh(this.round) * (1 - this.queue.length / Math.max(1, this.roundLength))) / all;
  }
  get done(): boolean { return this.round >= this.sizes.length - 1 && !this.queue.length; }

  /** Paints for about `ms`, and says which part of the picture changed. */
  next(ms: number, clock: () => number = () => performance.now()): Window | null {
    const until = clock() + ms, first = this.round < 0;
    let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
    while (!this.done) {
      if (!this.queue.length) { this.round++; this.plan(); this.roundLength = this.queue.length; if (!this.queue.length) continue; }
      const W = this.lay(this.queue.pop()!);
      if (W) { x0 = Math.min(x0, W.x); y0 = Math.min(y0, W.y); x1 = Math.max(x1, W.x + W.w); y1 = Math.max(y1, W.y + W.h); }
      if (clock() >= until) break;
    }
    // The first look is at the whole canvas, with its ground.
    if (first) return { x: 0, y: 0, w: this.width, h: this.height };
    return x1 > x0 ? { x: x0, y: y0, w: x1 - x0, h: y1 - y0 } : null;
  }

  /** A copy of part of it, to show. */
  part(at: Window): Uint8ClampedArray<ArrayBuffer> {
    const out = new Uint8ClampedArray(at.w * at.h * 4);
    for (let y = 0; y < at.h; y++) { const from = ((at.y + y) * this.width + at.x) * 4; out.set(this.layer.subarray(from, from + at.w * 4), y * at.w * 4); }
    return out;
  }

  private lay(p: Planned): Window | null {
    const pad = p.points.reduce((m, q) => Math.max(m, q.width / 2), 0) + 3;
    const x = Math.max(0, Math.floor(Math.min(...p.points.map((q) => q.x)) - pad)), y = Math.max(0, Math.floor(Math.min(...p.points.map((q) => q.y)) - pad));
    const w = Math.min(this.width, Math.ceil(Math.max(...p.points.map((q) => q.x)) + pad)) - x, h = Math.min(this.height, Math.ceil(Math.max(...p.points.map((q) => q.y)) + pad)) - y;
    if (w <= 0 || h <= 0) return null;
    const S = STYLE[this.options.style], window = { x, y, w, h };
    let under: Uint8ClampedArray | null = null;
    if (S.brush.mix > 0 && S.brush.medium === 'oil') {
      under = new Uint8ClampedArray(w * h * 4);
      for (let j = 0; j < h; j++) { const from = ((y + j) * this.width + x) * 4; under.set(this.layer.subarray(from, from + w * 4), j * w * 4); }
    }
    const stroke = new MediaStroke(window, S.brush, p.color, under, ++this.strokes);
    stroke.draw(p.points);
    if (S.brush.medium === 'wash') washOver(this.layer, this.width, stroke); else layOver(this.layer, this.width, stroke);
    return window;
  }

  /** The strokes of this round: where the painting is still off by more than it should be, longest-off first within each square. */
  private plan(): void {
    const { seen: { w, h, scale }, random, options } = this, S = STYLE[options.style], size = this.sizes[this.round]!, last = this.round === this.sizes.length - 1;
    const r = Math.max(0.8, (size * scale) / 2);
    const goal = this.round === this.sizes.length - 1 && r < 1.6 ? this.seen.rgb : blurred(this.seen.rgb, w, h, 3, r * 0.55);
    // Judged at arm's length: the light on the paint's ridges is not a wrong color.
    const now = blurred(see(this.layer, this.width, this.height).rgb, w, h, 3, r * 0.55);
    const flow = flowOf(goal, w, h, Math.max(3, r * 1.4));
    const step = Math.max(2, Math.round(r * (S.brush.medium === 'wash' ? 1.6 : this.round === 0 ? 0.9 : 1.05))), off = this.round === 0 && S.brush.medium !== 'wash' ? -1 : S.off * (last ? 0.85 : 1);
    const far = (i: number, c: Float32Array, j: number) => apart(goal[i]! - c[j]!, goal[i + 1]! - c[j + 1]!, goal[i + 2]! - c[j + 2]!);
    // A wash can't make anything lighter: only what is still too light counts.
    const wrong = S.brush.medium === 'wash' ? (i: number) => apart(Math.max(0, now[i]! - goal[i]!), Math.max(0, now[i + 1]! - goal[i + 1]!), Math.max(0, now[i + 2]! - goal[i + 2]!)) : (i: number) => far(i, now, i);
    this.queue = [];
    for (let gy = 0; gy < h; gy += step) for (let gx = 0; gx < w; gx += step) {
      let sum = 0, count = 0, worst = -1, bx = gx, by = gy;
      for (let y = gy; y < Math.min(h, gy + step); y++) for (let x = gx; x < Math.min(w, gx + step); x++) {
        const k = (y * w + x) * 3, e = wrong(k);
        sum += e; count++;
        if (e > worst) { worst = e; bx = x; by = y; }
      }
      if (sum / count <= off) continue;
      if (this.round === 0) { bx = Math.min(w - 1, gx + Math.floor(random() * step)); by = Math.min(h - 1, gy + Math.floor(random() * step)); }
      const at = (by * w + bx) * 3, own = Float32Array.of(goal[at]!, goal[at + 1]!, goal[at + 2]!);
      // Both ways from there along the shape, while the color still fits.
      const longest = S.long * (0.6 + random() * 0.8), side = (way: number): MediaPoint[] => {
        const out: MediaPoint[] = [];
        let x = bx, y = by, px = flow.x[by * w + bx]! * way, py = flow.y[by * w + bx]! * way;
        for (let n = 0; n < longest / 2; n++) {
          const i = Math.round(y) * w + Math.round(x);
          let fx = flow.x[i]!, fy = flow.y[i]!;
          if (fx * px + fy * py < 0) { fx = -fx; fy = -fy; }
          px = px * 0.4 + fx * 0.6; py = py * 0.4 + fy * 0.6;
          const l = Math.hypot(px, py) || 1;
          x += (px / l) * r; y += (py / l) * r;
          if (x < 0 || y < 0 || x > w - 1 || y > h - 1) break;
          const k = (Math.round(y) * w + Math.round(x)) * 3;
          // It stops where its own color would be further off than what is there.
          if (n > 0 && S.brush.medium === 'wash' ? far(k, own, 0) > 30 : n > 0 && this.round > 0 && far(k, own, 0) > Math.max(12, far(k, now, k))) break;
          out.push({ x: x / scale, y: y / scale, width: size });
        }
        return out;
      };
      const points = [...side(-1).reverse(), { x: (bx + 0.5) / scale, y: (by + 0.5) / scale, width: size }, ...side(1)];
      if (points.length < 2) points.push({ x: points[0]!.x + (flow.x[by * w + bx]! * r) / scale, y: points[0]!.y + (flow.y[by * w + bx]! * r) / scale, width: size });
      if (random() < 0.5) points.reverse();
      // Pressed on, then let up, a little differently each time.
      const full = 0.85 + random() * 0.3;
      points.forEach((q, i) => { const t = points.length > 1 ? i / (points.length - 1) : 0.5; q.width = size * full * (0.75 + 0.25 * Math.sin(Math.PI * Math.min(1, t * 1.4 + 0.15))); q.pressure = 1 - 0.35 * t; });
      this.queue.push({ points, color: lively(own, random) });
    }
    // Laid in no order, so no row of strokes shows.
    for (let i = this.queue.length - 1; i > 0; i--) { const j = Math.floor(random() * (i + 1)); [this.queue[i], this.queue[j]] = [this.queue[j]!, this.queue[i]!]; }
  }
}

/** What a painting under way tells: a part of it as it is now, how far along it is (0 to 1), and when it is finished. */
export interface PaintingNews { onPart: (at: Window, pixels: Uint8ClampedArray<ArrayBuffer>, progress: number) => void; onDone: () => void; onFail: (why: Error) => void }
/** Begins painting `picture` again, off the page's thread. Returns what stops it. */
export function startPainting(picture: Uint8ClampedArray<ArrayBuffer>, width: number, height: number, options: PaintingOptions, news: PaintingNews): () => void {
  const worker = new Worker(new URL('./paint-by-hand.worker.ts', import.meta.url), { type: 'module' });
  worker.onmessage = (e: MessageEvent<{ done?: boolean; at: Window; pixels: Uint8ClampedArray<ArrayBuffer>; progress: number }>) => {
    if (e.data.done) { worker.terminate(); news.onDone(); } else news.onPart(e.data.at, e.data.pixels, e.data.progress);
  };
  worker.onerror = (e) => { worker.terminate(); news.onFail(new Error(e.message || 'The painting could not be started.')); };
  worker.postMessage({ picture, width, height, options });
  return () => worker.terminate();
}

/** Every color a touch further from gray, as a painter sees them; the brightest and darkest keep their hue. */
function stronger(rgb: Float32Array, by: number): void {
  for (let i = 0; i < rgb.length; i += 3) {
    const grey = rgb[i]! * 0.3 + rgb[i + 1]! * 0.59 + rgb[i + 2]! * 0.11;
    // No further than each channel can go, so a bright sky does not turn.
    let k = by;
    for (let c = 0; c < 3; c++) { const d = rgb[i + c]! - grey; if (d > 0) k = Math.min(k, Math.max(1, (255 - grey) / d)); else if (d < 0) k = Math.min(k, Math.max(1, -grey / d)); }
    for (let c = 0; c < 3; c++) rgb[i + c] = grey + (rgb[i + c]! - grey) * k;
  }
}
/** Lays a wash over `layer`. It only darkens, and no further than its own color, so washes over each other stay clear. */
function washOver(layer: Uint8ClampedArray, width: number, stroke: MediaStroke): void {
  const { window: W, out } = stroke;
  for (let y = 0; y < W.h; y++) for (let x = 0; x < W.w; x++) {
    const k = (y * W.w + x) * 4, a = Math.min(0.95, (out[k + 3]! / 255) * 1.35);
    if (a <= 0) continue;
    const o = ((W.y + y) * width + W.x + x) * 4;
    for (let c = 0; c < 3; c++) layer[o + c] = Math.min(layer[o + c]!, layer[o + c]! + (out[k + c]! - layer[o + c]!) * a);
  }
}
/** A color as a painter mixes it: never quite the same twice. */
function lively(c: Float32Array, random: () => number): [number, number, number] {
  const tone = 1 + (random() - 0.5) * 0.07, warm = (random() - 0.5) * 8;
  const v = (i: number) => Math.min(255, Math.max(0, c[i]! * tone + (i === 0 ? warm : i === 2 ? -warm : 0)));
  return [v(0), v(1), v(2)];
}
