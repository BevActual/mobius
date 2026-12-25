import { adjustPixel, blankAdjustment } from '../photo/photo-edit';

/**
 * Paint's adjustment layers (docs/design/paint.md, round 4): Photo's light and colour sliders, applied to everything
 * below the layer (or, clipped, to the one layer below), through the layer's opacity and mask. The layer has no pixels
 * of its own. In the `.ora` file it is an empty layer with `mobius:adjust` holding these settings as JSON.
 */

export interface AdjustSpec { exposure: number; contrast: number; highlights: number; shadows: number; warmth: number; tint: number; saturation: number }
export type AdjustKey = keyof AdjustSpec;

/** The sliders, in Photo's order, each from -100 to 100. */
export const ADJUST_SLIDERS: readonly { key: AdjustKey; label: string }[] = [
  { key: 'exposure', label: 'Exposure' },
  { key: 'contrast', label: 'Contrast' },
  { key: 'highlights', label: 'Highlights' },
  { key: 'shadows', label: 'Shadows' },
  { key: 'warmth', label: 'Warmth' },
  { key: 'tint', label: 'Tint' },
  { key: 'saturation', label: 'Saturation' },
];

export const plainAdjust = (): AdjustSpec => ({ exposure: 0, contrast: 0, highlights: 0, shadows: 0, warmth: 0, tint: 0, saturation: 0 });
export const isPlainAdjust = (a: AdjustSpec): boolean => ADJUST_SLIDERS.every((s) => a[s.key] === 0);

/** Settings read from a file, each checked; null when it isn't one. */
export function readAdjust(raw: unknown): AdjustSpec | null {
  let o: unknown = raw;
  if (typeof raw === 'string') { try { o = JSON.parse(raw); } catch { return null; } }
  if (!o || typeof o !== 'object' || Array.isArray(o)) return null;
  const r = o as Record<string, unknown>;
  const out = plainAdjust();
  for (const { key } of ADJUST_SLIDERS) {
    const v = r[key];
    if (typeof v === 'number' && Number.isFinite(v)) out[key] = Math.min(100, Math.max(-100, v));
  }
  return out;
}

/** RGBA pixels changed in place by `spec`; see-through pixels keep their alpha. */
export function adjustPixels(data: Uint8ClampedArray, spec: AdjustSpec): void {
  if (isPlainAdjust(spec)) return;
  const a = { ...blankAdjustment('paint'), ...spec };
  for (let i = 0; i < data.length; i += 4) {
    if (data[i + 3] === 0) continue;
    const [r, g, b] = adjustPixel(data[i]!, data[i + 1]!, data[i + 2]!, a);
    data[i] = r; data[i + 1] = g; data[i + 2] = b;
  }
}
