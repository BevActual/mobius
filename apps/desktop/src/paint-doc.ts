/**
 * Paint's pure parts (docs/design/paint.md): the blend modes, picture sizes, the view's zoom, and where a brush puts
 * its dabs along a stroke. The pixels themselves live in canvases (usePaint.ts).
 */

/** Blend modes as the canvas names them (and OpenRaster, after `svg:`), with their words. */
export const BLENDS: readonly { value: GlobalCompositeOperation; label: string }[] = [
  { value: 'source-over', label: 'Normal' },
  { value: 'multiply', label: 'Multiply' },
  { value: 'screen', label: 'Screen' },
  { value: 'overlay', label: 'Overlay' },
  { value: 'darken', label: 'Darken' },
  { value: 'lighten', label: 'Lighten' },
  { value: 'color-dodge', label: 'Color dodge' },
  { value: 'color-burn', label: 'Color burn' },
  { value: 'hard-light', label: 'Hard light' },
  { value: 'soft-light', label: 'Soft light' },
  { value: 'difference', label: 'Difference' },
  { value: 'exclusion', label: 'Exclusion' },
  { value: 'hue', label: 'Hue' },
  { value: 'saturation', label: 'Saturation' },
  { value: 'color', label: 'Color' },
  { value: 'luminosity', label: 'Luminosity' },
  { value: 'lighter', label: 'Add' },
];
/** The canvas's word for a blend as kept (`src-over` in OpenRaster is the canvas's `source-over`). */
export const blendFromFile = (b: string): GlobalCompositeOperation => (b === 'src-over' ? 'source-over' : BLENDS.find((x) => x.value === b)?.value ?? 'source-over');
export const blendToFile = (b: GlobalCompositeOperation): string => (b === 'source-over' ? 'src-over' : b);

/** Sizes a new picture starts at. */
export const SIZES: readonly { id: string; label: string; width: number; height: number }[] = [
  { id: 'screen', label: 'Screen, 1920 × 1080', width: 1920, height: 1080 },
  { id: 'square', label: 'Square, 2048 × 2048', width: 2048, height: 2048 },
  { id: 'portrait', label: 'Portrait, 1600 × 2000', width: 1600, height: 2000 },
  { id: 'a4', label: 'A4 at 150 dpi, 1240 × 1754', width: 1240, height: 1754 },
  { id: '4k', label: '4K, 3840 × 2160', width: 3840, height: 2160 },
  { id: 'small', label: 'Small, 800 × 600', width: 800, height: 600 },
];
export const MAX_SIDE = 8192;
export const MAX_LAYERS = 100;

/** Zoom steps the view goes through with + and −, as a fraction (1 is 100%). */
export const ZOOMS = [0.05, 0.08, 0.125, 0.17, 0.25, 0.33, 0.5, 0.67, 0.75, 1, 1.5, 2, 3, 4, 6, 8, 12, 16, 24, 32] as const;
export const clampZoom = (z: number): number => Math.min(32, Math.max(0.05, z));
/** The next zoom step up (`by` 1) or down (−1) from `z`. */
export function zoomStep(z: number, by: 1 | -1): number {
  if (by > 0) return ZOOMS.find((s) => s > z * 1.001) ?? ZOOMS[ZOOMS.length - 1]!;
  return [...ZOOMS].reverse().find((s) => s < z * 0.999) ?? ZOOMS[0];
}
/** The zoom that fits a `w` × `h` picture in a `vw` × `vh` view with a margin, never above 100%. */
export const fitZoom = (w: number, h: number, vw: number, vh: number, margin = 48): number =>
  clampZoom(Math.min(1, Math.max(0.05, Math.min((vw - margin * 2) / w, (vh - margin * 2) / h))));
export const zoomWords = (z: number): string => `${Math.round(z * 100)}%`;

/** The brush's settings. `size` is its width in picture pixels at full pressure, `hardness` 0 (soft) to 1 (hard). */
export interface Brush { size: number; opacity: number; hardness: number; color: string }
export const BRUSH_SIZES = { min: 1, max: 500 } as const;
/** The brush's width at a pen's pressure (a mouse presses fully): no thinner than a fifth of its size. */
export const sizeAt = (size: number, pressure: number, pen: boolean): number => (pen ? size * (0.2 + 0.8 * Math.min(1, Math.max(0, pressure))) : size);
/** The gap between dabs, a share of the brush's width: close enough that a stroke reads as one line. */
export const spacingFor = (width: number): number => Math.max(0.5, width * 0.12);

export interface Dab { x: number; y: number; width: number }
/**
 * The dabs from point `a` to `b` (each with a width), starting `carry` pixels along (what the last stretch left
 * over), and how far past the last dab the stretch ends, for the next one.
 */
export function dabsAlong(a: Dab, b: Dab, carry: number): { dabs: Dab[]; carry: number } {
  const dx = b.x - a.x, dy = b.y - a.y;
  const length = Math.hypot(dx, dy);
  const dabs: Dab[] = [];
  let at = carry;
  for (let guard = 0; guard < 100_000; guard++) {
    const t = length === 0 ? 1 : at / length;
    if (t > 1) break;
    const width = a.width + (b.width - a.width) * t;
    dabs.push({ x: a.x + dx * t, y: a.y + dy * t, width });
    const step = spacingFor(width);
    if (length === 0) return { dabs, carry: step };
    at += step;
  }
  return { dabs, carry: at - length };
}

/** A rectangle in picture pixels, grown to whole pixels and kept inside the picture; null when it misses it. */
export function clipRect(r: { x0: number; y0: number; x1: number; y1: number }, w: number, h: number): { x: number; y: number; w: number; h: number } | null {
  const x = Math.max(0, Math.floor(r.x0)), y = Math.max(0, Math.floor(r.y0));
  const x1 = Math.min(w, Math.ceil(r.x1)), y1 = Math.min(h, Math.ceil(r.y1));
  return x1 > x && y1 > y ? { x, y, w: x1 - x, h: y1 - y } : null;
}

/** A layer's name not yet used: "Layer 2", "Layer 3" and so on. */
export function freshLayerName(names: readonly string[], base = 'Layer'): string {
  const taken = new Set(names.map((n) => n.toLowerCase()));
  for (let n = 1; ; n++) if (!taken.has(`${base} ${n}`.toLowerCase())) return `${base} ${n}`;
}

/** `#rrggbb` from any colour the canvas reads back (`rgb(…)`, or a picked pixel's numbers). */
export const hexOf = (r: number, g: number, b: number): string => `#${[r, g, b].map((v) => Math.round(Math.min(255, Math.max(0, v))).toString(16).padStart(2, '0')).join('')}`;
