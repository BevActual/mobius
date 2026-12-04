/** Paint's brush engine (docs/design/paint.md): each stroke is a run of dabs, each dab a small round picture stamped on. */
import { pixelSquare, spacingFor, type BrushSettings, type Dab } from './paint-doc';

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

/** The dab width at a pen's pressure, as the brush says (a mouse presses fully). */
export const widthAt = (s: BrushSettings, size: number, pressure: number, pen: boolean): number =>
  (pen && s.pressureSize ? size * (0.2 + 0.8 * Math.min(1, Math.max(0, pressure))) : size);
/** The spacing the brush asks for, as dabsAlong takes it. */
export const brushSpacing = (s: BrushSettings): number => s.spacing;
export { spacingFor };

/**
 * Stamps `dabs` on `g` with the brush: each at its width (varied by jitter), off the line by scatter, at the brush's
 * flow (and the pen's pressure when the brush says). Returns the area painted, in the canvas's pixels.
 */
export function stampDabs(g: CanvasRenderingContext2D, brush: LoadedBrush, dabs: readonly Dab[], random: () => number = Math.random): { x0: number; y0: number; x1: number; y1: number } {
  const s = brush.settings;
  const box = { x0: Infinity, y0: Infinity, x1: -Infinity, y1: -Infinity };
  if (s.pixel) {
    // Pixel art: whole pixels, solid, no soft edge and nothing at random.
    g.globalAlpha = 1;
    g.fillStyle = brush.color;
    for (const d of dabs) {
      const q = pixelSquare(d.x, d.y, d.width);
      g.fillRect(q.x, q.y, q.w, q.w);
      box.x0 = Math.min(box.x0, q.x - 1); box.y0 = Math.min(box.y0, q.y - 1);
      box.x1 = Math.max(box.x1, q.x + q.w + 1); box.y1 = Math.max(box.y1, q.y + q.w + 1);
    }
    return box;
  }
  for (const d of dabs) {
    const w = Math.max(1, d.width * (1 - s.jitter * random()));
    const a = random() * Math.PI * 2, r = s.scatter * d.width * random();
    const x = d.x + Math.cos(a) * r, y = d.y + Math.sin(a) * r;
    g.globalAlpha = Math.min(1, (s.flow / 100) * (s.pressureOpacity ? Math.max(0.05, d.pressure ?? 1) : 1));
    const sprite = brush.sprites[Math.floor(random() * brush.sprites.length)] ?? brush.sprites[0]!;
    if (brush.sprites.length > 1) {
      // Turned at random, so the grain does not line up dab after dab.
      g.save();
      g.translate(x, y);
      g.rotate(random() * Math.PI * 2);
      g.drawImage(sprite, -w / 2, -w / 2, w, w);
      g.restore();
    } else {
      g.drawImage(sprite, x - w / 2, y - w / 2, w, w);
    }
    box.x0 = Math.min(box.x0, x - w / 2 - 1); box.y0 = Math.min(box.y0, y - w / 2 - 1);
    box.x1 = Math.max(box.x1, x + w / 2 + 1); box.y1 = Math.max(box.y1, y + w / 2 + 1);
  }
  g.globalAlpha = 1;
  return box;
}
