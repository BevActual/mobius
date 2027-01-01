/**
 * Paint's pure parts (docs/design/paint.md): the blend modes, picture sizes, the view's zoom, and where a brush puts
 * its dabs along a stroke. The pixels themselves live in canvases (usePaint.ts).
 */

import type { Medium } from './paint-media';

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
/** A drawing on several frames (a mouth) is there once for each, but is one picture: this many places in all. */
export const MAX_PLACES = 1000;
/** How many more pictures `layers` has room for. */
export const roomIn = (layers: readonly { canvas: object }[]): number =>
  (layers.length >= MAX_PLACES ? 0 : Math.max(0, MAX_LAYERS - new Set(layers.map((l) => l.canvas)).size));

/** Zoom steps the view goes through with + and −, as a fraction (1 is 100%). */
export const ZOOMS = [0.05, 0.08, 0.125, 0.17, 0.25, 0.33, 0.5, 0.67, 0.75, 1, 1.5, 2, 3, 4, 6, 8, 12, 16, 24, 32] as const;
export const clampZoom = (z: number): number => Math.min(32, Math.max(0.05, z));
/** The next zoom step up (`by` 1) or down (−1) from `z`. */
export function zoomStep(z: number, by: 1 | -1): number {
  if (by > 0) return ZOOMS.find((s) => s > z * 1.001) ?? ZOOMS[ZOOMS.length - 1]!;
  return [...ZOOMS].reverse().find((s) => s < z * 0.999) ?? ZOOMS[0];
}
/** The zoom that fits a `w` × `h` picture in a `vw` × `vh` view with a margin: a big one shrinks to fit, and a small
 * one (pixel art, an icon) grows by a whole step of the zoom list (2×, 3×, 4×…), so its pixels stay square. */
export const fitZoom = (w: number, h: number, vw: number, vh: number, margin = 48): number => {
  const room = Math.min((vw - margin * 2) / w, (vh - margin * 2) / h);
  if (room >= 2) return [...ZOOMS].reverse().find((z) => Number.isInteger(z) && z <= room) ?? 1;
  return clampZoom(Math.min(1, Math.max(0.05, room)));
};
/** The zoom that fills a `vw` × `vh` view with the picture, when that hides only a little of it and doesn't blow it up; null
 * when the whole picture in sight is better (a tall one in a wide window, a small one, pixel art). */
export const fillZoom = (w: number, h: number, vw: number, vh: number): number | null => {
  const zoom = Math.max(vw / w, vh / h);
  return zoom <= 1.5 && (vw * vh) / (w * h * zoom * zoom) >= 0.8 ? zoom : null;
};
export const zoomWords = (z: number): string => `${Math.round(z * 100)}%`;

export const BRUSH_SIZES = { min: 1, max: 500 } as const;
/** The brush's width at a pen's pressure (a mouse presses fully): no thinner than a fifth of its size. */
export const sizeAt = (size: number, pressure: number, pen: boolean): number => (pen ? size * (0.2 + 0.8 * Math.min(1, Math.max(0, pressure))) : size);
/** The gap between dabs, a share (`spacing`) of the brush's width: close enough that a stroke reads as one line. */
export const spacingFor = (width: number, spacing = 0.12): number => Math.max(0.5, width * spacing);

/** One dab of paint: where, how wide, and how hard the pen pressed there (1 for a mouse). */
export interface Dab { x: number; y: number; width: number; pressure?: number }
/**
 * The dabs from point `a` to `b` (each with a width), starting `carry` pixels along (what the last stretch left
 * over), and how far past the last dab the stretch ends, for the next one.
 */
export function dabsAlong(a: Dab, b: Dab, carry: number, spacing = 0.12): { dabs: Dab[]; carry: number } {
  const dx = b.x - a.x, dy = b.y - a.y;
  const length = Math.hypot(dx, dy);
  const dabs: Dab[] = [];
  let at = carry;
  for (let guard = 0; guard < 100_000; guard++) {
    const t = length === 0 ? 1 : at / length;
    if (t > 1) break;
    const width = a.width + (b.width - a.width) * t;
    const pa = a.pressure ?? 1, pb = b.pressure ?? 1;
    dabs.push({ x: a.x + dx * t, y: a.y + dy * t, width, pressure: pa + (pb - pa) * t });
    const step = spacingFor(width, spacing);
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
export function freshLayerName(names: readonly string[], base = 'Layer', bare = false): string {
  const taken = new Set(names.map((n) => n.toLowerCase()));
  if (bare && !taken.has(base.toLowerCase())) return base;
  for (let n = 1; ; n++) if (!taken.has(`${base} ${n}`.toLowerCase())) return `${base} ${n}`;
}

/** `#rrggbb` from any colour the canvas reads back (`rgb(…)`, or a picked pixel's numbers). */
export const hexOf = (r: number, g: number, b: number): string => `#${[r, g, b].map((v) => Math.round(Math.min(255, Math.max(0, v))).toString(16).padStart(2, '0')).join('')}`;

/**
 * A brush (Procreate's and Krita's brush settings, the few that matter most): how wide and how strong, how the pen's
 * pressure changes it, and how each dab is shaped. `flow` is each dab's strength, `opacity` the whole stroke's most.
 */
export interface BrushSettings {
  size: number; opacity: number; flow: number; hardness: number;
  /** The gap between dabs, a share of the width (0.02 to 1). */
  spacing: number;
  /** How much each dab's width varies at random, and how far it lands off the line, as shares of the width. */
  jitter: number; scatter: number;
  /** A grainy edge, as chalk or pencil on paper (0 to 1). */
  grain: number;
  /** Whether pressing harder makes the line wider, and stronger. */
  pressureSize: boolean; pressureOpacity: boolean;
  /** How much the line trails the pen to smooth a shaky hand (0 to 0.95). */
  stabiliser: number;
  /** Pixel art: square dabs on whole pixels, no soft edge (the Pixel brush). */
  pixel?: boolean;
  /** Real paint, or a stick on rough paper: what it is, and how it behaves (paint-media.ts). */
  media?: BrushMedia | undefined;
}
/** A brush that paints with a medium: each amount 0 to 1, as `MediaSettings` tells. */
export interface BrushMedia { medium: Medium; bristles: number; mix: number; body: number; paper: number }
/** Where a brush stands in the list. */
export type BrushGroup = 'basic' | 'paint' | 'dry';
export const BRUSH_GROUPS: readonly { id: BrushGroup; label: string }[] = [{ id: 'basic', label: 'Brushes and pens' }, { id: 'paint', label: 'Paint' }, { id: 'dry', label: 'Charcoal and pastel' }];
export interface BrushPreset extends BrushSettings { id: string; name: string }
const media = (id: string, name: string, size: number, flow: number, m: BrushMedia, more: Partial<BrushPreset> = {}): BrushPreset =>
  ({ id, name, size, opacity: 100, flow, hardness: 80, spacing: 0.06, jitter: 0, scatter: 0, grain: 0, pressureSize: true, pressureOpacity: true, stabiliser: 0.25, media: m, ...more });
export const BRUSHES: readonly BrushPreset[] = [
  { id: 'round', name: 'Round', size: 12, opacity: 100, flow: 100, hardness: 80, spacing: 0.1, jitter: 0, scatter: 0, grain: 0, pressureSize: true, pressureOpacity: false, stabiliser: 0.2 },
  { id: 'pencil', name: 'Pencil', size: 4, opacity: 90, flow: 80, hardness: 95, spacing: 0.08, jitter: 0.05, scatter: 0, grain: 0.55, pressureSize: true, pressureOpacity: true, stabiliser: 0.1 },
  { id: 'ink', name: 'Ink pen', size: 6, opacity: 100, flow: 100, hardness: 98, spacing: 0.05, jitter: 0, scatter: 0, grain: 0, pressureSize: true, pressureOpacity: false, stabiliser: 0.5 },
  { id: 'marker', name: 'Marker', size: 24, opacity: 70, flow: 100, hardness: 70, spacing: 0.06, jitter: 0, scatter: 0, grain: 0, pressureSize: false, pressureOpacity: true, stabiliser: 0.3 },
  { id: 'soft', name: 'Soft round', size: 60, opacity: 100, flow: 35, hardness: 0, spacing: 0.08, jitter: 0, scatter: 0, grain: 0, pressureSize: true, pressureOpacity: true, stabiliser: 0.2 },
  { id: 'airbrush', name: 'Airbrush', size: 120, opacity: 100, flow: 8, hardness: 0, spacing: 0.05, jitter: 0, scatter: 0, grain: 0, pressureSize: false, pressureOpacity: true, stabiliser: 0 },
  { id: 'chalk', name: 'Chalk', size: 30, opacity: 100, flow: 80, hardness: 60, spacing: 0.15, jitter: 0.2, scatter: 0.1, grain: 0.85, pressureSize: true, pressureOpacity: true, stabiliser: 0.1 },
  { id: 'pixel', name: 'Pixel', size: 1, opacity: 100, flow: 100, hardness: 100, spacing: 0.25, jitter: 0, scatter: 0, grain: 0, pressureSize: false, pressureOpacity: false, stabiliser: 0, pixel: true },
  { id: 'spray', name: 'Spatter', size: 14, opacity: 100, flow: 90, hardness: 90, spacing: 0.6, jitter: 0.6, scatter: 1.6, grain: 0, pressureSize: false, pressureOpacity: true, stabiliser: 0 },
  media('oil', 'Oil', 56, 80, { medium: 'oil', bristles: 0.6, mix: 0.4, body: 0.6, paper: 0.35 }),
  media('knife', 'Palette knife', 80, 100, { medium: 'oil', bristles: 0.15, mix: 0.2, body: 1, paper: 0.05 }, { pressureSize: false }),
  media('dry-brush', 'Dry brush', 64, 28, { medium: 'oil', bristles: 1, mix: 0.1, body: 0.25, paper: 0.8 }),
  media('gouache', 'Gouache', 40, 100, { medium: 'oil', bristles: 0.3, mix: 0.05, body: 0.12, paper: 0.15 }),
  media('watercolor', 'Watercolor', 72, 80, { medium: 'wash', bristles: 0, mix: 0.4, body: 0, paper: 0.5 }),
  media('charcoal', 'Charcoal', 34, 70, { medium: 'dry', bristles: 0, mix: 0, body: 0, paper: 0.9 }, { stabiliser: 0.1 }),
  media('pastel', 'Pastel', 44, 100, { medium: 'dry', bristles: 0, mix: 0, body: 0, paper: 0.6 }, { stabiliser: 0.1 }),
  media('colored-pencil', 'Colored pencil', 9, 60, { medium: 'dry', bristles: 0, mix: 0, body: 0, paper: 0.75 }, { stabiliser: 0.1 }),
];
export const brushGroup = (b: BrushSettings): BrushGroup => (!b.media ? 'basic' : b.media.medium === 'dry' ? 'dry' : 'paint');
export const brushById = (id: string): BrushPreset => BRUSHES.find((b) => b.id === id) ?? BRUSHES[0]!;
const readMedia = (saved: unknown, preset: BrushMedia): BrushMedia => {
  const o = (saved && typeof saved === 'object' ? saved : {}) as Record<string, unknown>;
  const n = (k: 'bristles' | 'mix' | 'body' | 'paper') => { const v = Number(o[k] ?? NaN); return Number.isFinite(v) ? Math.min(1, Math.max(0, v)) : preset[k]; };
  // The medium is the brush's own, so another brush's settings never turn oil into chalk.
  return { medium: preset.medium, bristles: n('bristles'), mix: n('mix'), body: n('body'), paper: n('paper') };
};
/** Settings kept from before, each checked and kept in range; anything missing comes from `preset`. */
export function readBrush(saved: unknown, preset: BrushPreset): BrushSettings {
  const o = (saved && typeof saved === 'object' ? saved : {}) as Record<string, unknown>;
  const n = (k: keyof BrushSettings, min: number, max: number) => { const v = Number(o[k]); return Number.isFinite(v) ? Math.min(max, Math.max(min, v)) : (preset[k] as number); };
  const b = (k: keyof BrushSettings) => (typeof o[k] === 'boolean' ? (o[k] as boolean) : (preset[k] as boolean));
  return {
    size: n('size', BRUSH_SIZES.min, BRUSH_SIZES.max), opacity: n('opacity', 1, 100), flow: n('flow', 1, 100), hardness: n('hardness', 0, 100),
    spacing: n('spacing', 0.02, 1), jitter: n('jitter', 0, 1), scatter: n('scatter', 0, 2), grain: n('grain', 0, 1),
    pressureSize: b('pressureSize'), pressureOpacity: b('pressureOpacity'), stabiliser: n('stabiliser', 0, 0.95),
    ...(preset.pixel ? { pixel: true } : {}),
    ...(preset.media ? { media: readMedia(o.media, preset.media) } : {}),
  };
}
/** Where the line is drawn to when the pen is at `to`: it trails behind by `amount` (0 follows exactly). */
export const stabilise = (from: { x: number; y: number }, to: { x: number; y: number }, amount: number): { x: number; y: number } => ({
  x: from.x + (to.x - from.x) * (1 - amount),
  y: from.y + (to.y - from.y) * (1 - amount),
});

/** Colours: `#rrggbb` to and from hue (0 to 360), saturation and value (0 to 1). */
export function hexToRgb(hex: string): [number, number, number] | null {
  const m = /^#?([0-9a-f]{3}|[0-9a-f]{6})$/i.exec(hex.trim());
  if (!m) return null;
  const h = m[1]!.length === 3 ? m[1]!.split('').map((c) => c + c).join('') : m[1]!;
  return [parseInt(h.slice(0, 2), 16), parseInt(h.slice(2, 4), 16), parseInt(h.slice(4, 6), 16)];
}
export function rgbToHsv(r: number, g: number, b: number): { h: number; s: number; v: number } {
  const R = r / 255, G = g / 255, B = b / 255;
  const max = Math.max(R, G, B), min = Math.min(R, G, B), d = max - min;
  let h = 0;
  if (d) h = max === R ? ((G - B) / d) % 6 : max === G ? (B - R) / d + 2 : (R - G) / d + 4;
  return { h: (h * 60 + 360) % 360, s: max ? d / max : 0, v: max };
}
export function hsvToHex(h: number, s: number, v: number): string {
  const f = (n: number) => { const k = (n + h / 60) % 6; return v - v * s * Math.max(0, Math.min(k, 4 - k, 1)); };
  return hexOf(f(5) * 255, f(3) * 255, f(1) * 255);
}
/** The colours a palette starts with: ink, greys and a painter's spread. */
export const SWATCHES = ['#1f2430', '#ffffff', '#8a8f98', '#3d4250', '#e5484d', '#f76b15', '#ffc53d', '#46a758', '#12a594', '#0090ff', '#3e63dd', '#8e4ec6', '#d6409f', '#a18072', '#f1e3c8', '#6e3b1e'] as const;
export const MAX_RECENT = 10;
/** The recent colours with `color` first, once each. */
export const withRecent = (recent: readonly string[], color: string): string[] => [color.toLowerCase(), ...recent.filter((c) => c.toLowerCase() !== color.toLowerCase())].slice(0, MAX_RECENT);

/** The whole pixels a pixel dab of width `w` at (`x`, `y`) covers: a square, its corner on the pixel grid. */
export function pixelSquare(x: number, y: number, w: number): { x: number; y: number; w: number } {
  const side = Math.max(1, Math.round(w));
  return { x: Math.floor(x - side / 2 + 0.5), y: Math.floor(y - side / 2 + 0.5), w: side };
}
