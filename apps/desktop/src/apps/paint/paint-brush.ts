/** Paint's brush engine (docs/design/paint.md): each stroke is a run of dabs, each dab a small round picture stamped on. */
import { hexToRgb, pixelSquare, spacingFor, type BrushSettings, type Dab } from './paint-doc';
import { MediaStroke } from './paint-media';
import { copiesOf, partsOf, type Size } from './paint-repeat';

const SPRITE = 128;
/** A round dab in `color` at a hardness (0 soft to 1 hard), with a grainy edge when `grain` is above 0. */
export function dabSprite(hardness: number, color: string, grain = 0, seed = 1): HTMLCanvasElement {
  const c = document.createElement('canvas');
  c.width = SPRITE; c.height = SPRITE;
  const g = c.getContext('2d')!;
  const grad = g.createRadialGradient(SPRITE / 2, SPRITE / 2, 0, SPRITE / 2, SPRITE / 2, SPRITE / 2);
  const h = Math.min(0.99, Math.max(0, hardness));
  grad.addColorStop(0, color);
  grad.addColorStop(h, color);
  grad.addColorStop(1, `${color}00`);
  g.fillStyle = grad;
  g.fillRect(0, 0, SPRITE, SPRITE);
  if (grain > 0) {
    // Holes in the paint, as chalk or a soft pencil leaves on rough paper: a fixed noise so the grain stays the same.
    const img = g.getImageData(0, 0, SPRITE, SPRITE);
    let r = seed * 2654435761 >>> 0;
    for (let i = 3; i < img.data.length; i += 4) {
      r = (r * 1664525 + 1013904223) >>> 0;
      const n = r / 4294967296;
      const cut = grain * 0.6;
      if (n < cut) img.data[i] = Math.round(img.data[i]! * (n / cut));
    }
    g.putImageData(img, 0, 0);
  }
  return c;
}

/** A brush ready to paint with: its settings and the dab pictures it stamps (a few, turned, so grain does not repeat). */
export interface LoadedBrush { settings: BrushSettings; sprites: HTMLCanvasElement[]; erase: boolean; color: string }
export function loadBrush(settings: BrushSettings, color: string, erase: boolean): LoadedBrush {
  const n = settings.grain > 0 ? 4 : 1;
  return { settings, erase, color: erase ? '#000000' : color, sprites: Array.from({ length: n }, (_, i) => dabSprite(settings.hardness / 100, erase ? '#000000' : color, settings.grain, i + 1)) };
}

/** A stroke of real paint begun on a `w` × `h` picture, for a brush with a medium; `under` is the layer it goes on. */
export interface MediaRun { stroke: MediaStroke; image: ImageData }
export function beginMedia(settings: BrushSettings, color: string, w: number, h: number, under: Uint8ClampedArray | null, seed: number, repeats = false): MediaRun | null {
  const m = settings.media;
  if (!m) return null;
  const stroke = new MediaStroke({ x: 0, y: 0, w, h }, { ...m, flow: settings.flow / 100 }, hexToRgb(color) ?? [0, 0, 0], under, seed, repeats);
  return { stroke, image: new ImageData(stroke.out, w, h) };
}
/** Paints on through `dabs` (`copies` of each, for symmetry) and puts what changed on `g`; the part changed, or null. */
export function runMedia(g: CanvasRenderingContext2D, run: MediaRun, settings: BrushSettings, dabs: readonly Dab[] | null, copies = 1): { x0: number; y0: number; x1: number; y1: number } | null {
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  const take = (b: { x: number; y: number; w: number; h: number } | null) => { if (b) { x0 = Math.min(x0, b.x); y0 = Math.min(y0, b.y); x1 = Math.max(x1, b.x + b.w); y1 = Math.max(y1, b.y + b.h); } };
  if (dabs) dabs.forEach((d, i) => take(run.stroke.to(settings.pressureOpacity ? d : { ...d, pressure: 1 }, i % copies)));
  else take(run.stroke.end());
  if (x1 <= x0) return null;
  if (!run.stroke.repeats) { g.putImageData(run.image, 0, 0, x0, y0, x1 - x0, y1 - y0); return { x0, y0, x1, y1 }; }
  const parts = partsOf({ x: x0, y: y0, w: x1 - x0, h: y1 - y0 }, run.stroke.window);
  for (const b of parts) g.putImageData(run.image, 0, 0, b.x, b.y, b.w, b.h);
  return { x0: Math.min(...parts.map((b) => b.x)), y0: Math.min(...parts.map((b) => b.y)), x1: Math.max(...parts.map((b) => b.x + b.w)), y1: Math.max(...parts.map((b) => b.y + b.h)) };
}

/** The dab width at a pen's pressure, as the brush says (a mouse presses fully). */
export const widthAt = (s: BrushSettings, size: number, pressure: number, pen: boolean): number =>
  (pen && s.pressureSize ? size * (0.2 + 0.8 * Math.min(1, Math.max(0, pressure))) : size);
export { spacingFor };

/**
 * Stamps `dabs` on `g` with the brush: each at its width (varied by jitter), off the line by scatter, at the brush's
 * flow (and the pen's pressure when the brush says). In a picture that `repeats`, a dab over an edge comes in at the other,
 * the same in every way. Returns the area painted, in the canvas's pixels.
 */
export function stampDabs(g: CanvasRenderingContext2D, brush: LoadedBrush, dabs: readonly Dab[], random: () => number = Math.random, repeats: Size | null = null): { x0: number; y0: number; x1: number; y1: number } {
  const s = brush.settings;
  const box = { x0: Infinity, y0: Infinity, x1: -Infinity, y1: -Infinity };
  const places = (x: number, y: number, r: number): [number, number][] => (repeats ? copiesOf(x, y, r, repeats) : [[x, y]]);
  if (s.pixel) {
    // Pixel art: whole pixels, solid, no soft edge and nothing at random.
    g.globalAlpha = 1;
    g.fillStyle = brush.color;
    for (const d of dabs) {
      const q = pixelSquare(d.x, d.y, d.width);
      for (const [x, y] of places(q.x, q.y, q.w)) {
        g.fillRect(x, y, q.w, q.w);
        box.x0 = Math.min(box.x0, x - 1); box.y0 = Math.min(box.y0, y - 1);
        box.x1 = Math.max(box.x1, x + q.w + 1); box.y1 = Math.max(box.y1, y + q.w + 1);
      }
    }
    return box;
  }
  for (const d of dabs) {
    const w = Math.max(1, d.width * (1 - s.jitter * random()));
    const a = random() * Math.PI * 2, r = s.scatter * d.width * random();
    const at = places(d.x + Math.cos(a) * r, d.y + Math.sin(a) * r, w / 2 + 1);
    g.globalAlpha = Math.min(1, (s.flow / 100) * (s.pressureOpacity ? Math.max(0.05, d.pressure ?? 1) : 1));
    const sprite = brush.sprites[Math.floor(random() * brush.sprites.length)] ?? brush.sprites[0]!;
    // Turned at random, so the grain does not line up dab after dab.
    const turn = brush.sprites.length > 1 ? random() * Math.PI * 2 : 0;
    for (const [x, y] of at) {
      if (turn) {
        g.save();
        g.translate(x, y);
        g.rotate(turn);
        g.drawImage(sprite, -w / 2, -w / 2, w, w);
        g.restore();
      } else {
        g.drawImage(sprite, x - w / 2, y - w / 2, w, w);
      }
      box.x0 = Math.min(box.x0, x - w / 2 - 1); box.y0 = Math.min(box.y0, y - w / 2 - 1);
      box.x1 = Math.max(box.x1, x + w / 2 + 1); box.y1 = Math.max(box.y1, y + w / 2 + 1);
    }
  }
  g.globalAlpha = 1;
  return box;
}
