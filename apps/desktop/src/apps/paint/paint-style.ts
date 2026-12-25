/**
 * Paint's layer styles (docs/design/paint.md, round 6): a drop shadow and an outline drawn round what a layer has,
 * worked out from its pixels each time they change, so they follow as it is painted or moved. Kept in the `.ora` file
 * as `mobius:style` JSON beside the layer; other apps see the layer without them.
 */

export interface LayerStyle {
  /** Down and to the right by `distance` pixels, softened by `blur`, at `opacity` (0 to 100). */
  shadow?: { distance: number; blur: number; opacity: number } | null;
  /** Round the outside of the layer's shapes, `size` pixels wide, in `color` (#rrggbb). */
  stroke?: { size: number; color: string } | null;
}

export const SHADOW = { distance: 12, blur: 16, opacity: 45 } as const;
export const STROKE_SIZE = 6;

const num = (v: unknown, lo: number, hi: number, d: number) => (typeof v === 'number' && Number.isFinite(v) ? Math.min(hi, Math.max(lo, v)) : d);

/** A style read from a file, each part checked; null when it has none. */
export function readStyle(raw: unknown): LayerStyle | null {
  let o: unknown = raw;
  if (typeof raw === 'string') { try { o = JSON.parse(raw); } catch { return null; } }
  if (!o || typeof o !== 'object' || Array.isArray(o)) return null;
  const r = o as Record<string, unknown>;
  const out: LayerStyle = {};
  if (r.shadow && typeof r.shadow === 'object') {
    const s = r.shadow as Record<string, unknown>;
    out.shadow = { distance: num(s.distance, 0, 200, SHADOW.distance), blur: num(s.blur, 0, 200, SHADOW.blur), opacity: num(s.opacity, 0, 100, SHADOW.opacity) };
  }
  if (r.stroke && typeof r.stroke === 'object') {
    const s = r.stroke as Record<string, unknown>;
    out.stroke = { size: num(s.size, 1, 100, STROKE_SIZE), color: typeof s.color === 'string' && /^#[0-9a-f]{6}$/i.test(s.color) ? s.color : '#000000' };
  }
  return out.shadow || out.stroke ? out : null;
}

/** Where the outline's copies of the layer go: rings out to `size`, close enough that the edge stays smooth. */
export function strokeOffsets(size: number): [number, number][] {
  const out: [number, number][] = [];
  for (let r = size; r > 0; r -= Math.max(1, size / 3)) {
    const n = Math.min(48, Math.max(8, Math.ceil((2 * Math.PI * r) / 1.5)));
    for (let k = 0; k < n; k++) out.push([Math.cos((2 * Math.PI * k) / n) * r, Math.sin((2 * Math.PI * k) / n) * r]);
  }
  return out;
}

/** `pixels` (the layer as it shows) with its style: the outline behind it, and the shadow of both behind that. */
export function styled(pixels: HTMLCanvasElement, style: LayerStyle, make: (w: number, h: number) => HTMLCanvasElement): HTMLCanvasElement {
  const w = pixels.width, h = pixels.height;
  let shape = pixels;
  if (style.stroke) {
    const tint = make(w, h);
    const tg = tint.getContext('2d')!;
    tg.drawImage(pixels, 0, 0);
    tg.globalCompositeOperation = 'source-in';
    tg.fillStyle = style.stroke.color;
    tg.fillRect(0, 0, w, h);
    shape = make(w, h);
    const sg = shape.getContext('2d')!;
    for (const [dx, dy] of strokeOffsets(style.stroke.size)) sg.drawImage(tint, dx, dy);
    sg.drawImage(pixels, 0, 0);
  }
  if (!style.shadow || style.shadow.opacity <= 0) return shape;
  const out = make(w, h);
  const og = out.getContext('2d')!;
  const d = style.shadow.distance / Math.SQRT2;
  og.shadowColor = `rgba(0, 0, 0, ${style.shadow.opacity / 100})`;
  og.shadowBlur = style.shadow.blur;
  og.shadowOffsetX = d; og.shadowOffsetY = d;
  og.drawImage(shape, 0, 0);
  return out;
}
