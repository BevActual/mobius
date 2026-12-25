/**
 * Paint's text layers (docs/design/paint.md, round 4): words kept as words, so they can be changed later, and drawn
 * into the layer's pixels for everything else (blending, masks, the merged picture other apps see).
 *
 * In the `.ora` file a text layer is an ordinary layer (its PNG) with `mobius:text` holding the spec as JSON.
 */

export type TextAlign = 'left' | 'center' | 'right';
export interface TextSpec {
  text: string;
  /** One of FONTS' ids. */
  font: string;
  /** Height of a line's letters, in the picture's pixels. */
  size: number;
  color: string;
  bold: boolean;
  italic: boolean;
  align: TextAlign;
  /** Where the text box's top left is (or its top centre or right, by `align`), in the picture's pixels. */
  x: number;
  y: number;
}

export const FONTS: readonly { id: string; name: string; stack: string }[] = [
  { id: 'sans', name: 'Sans', stack: '"Inter Variable", "Segoe UI", system-ui, sans-serif' },
  { id: 'serif', name: 'Serif', stack: 'Georgia, "Times New Roman", serif' },
  { id: 'mono', name: 'Mono', stack: '"JetBrains Mono Variable", "Cascadia Mono", Consolas, monospace' },
  { id: 'hand', name: 'Hand', stack: '"Segoe Print", "Comic Sans MS", "Bradley Hand", cursive' },
];
export const TEXT_SIZES = { min: 4, max: 800 } as const;
export const LINE_HEIGHT = 1.25;
export const MAX_TEXT = 5000;

/** The CSS font for `spec` at `scale` (the canvas's, or the view's zoom). */
export const fontOf = (spec: TextSpec, scale = 1): string =>
  `${spec.italic ? 'italic ' : ''}${spec.bold ? '700' : '400'} ${spec.size * scale}px ${(FONTS.find((f) => f.id === spec.font) ?? FONTS[0]!).stack}`;

/** A spec read from a file or kept setting, each part checked; null when it isn't one. */
export function readTextSpec(raw: unknown): TextSpec | null {
  let o: unknown = raw;
  if (typeof raw === 'string') { try { o = JSON.parse(raw); } catch { return null; } }
  if (!o || typeof o !== 'object') return null;
  const r = o as Record<string, unknown>;
  if (typeof r.text !== 'string') return null;
  const num = (v: unknown, d: number) => (typeof v === 'number' && Number.isFinite(v) ? v : d);
  return {
    text: r.text.slice(0, MAX_TEXT),
    font: FONTS.some((f) => f.id === r.font) ? (r.font as string) : 'sans',
    size: Math.min(TEXT_SIZES.max, Math.max(TEXT_SIZES.min, num(r.size, 48))),
    color: typeof r.color === 'string' && /^#[0-9a-f]{6}$/i.test(r.color) ? r.color : '#1f2430',
    bold: r.bold === true,
    italic: r.italic === true,
    align: r.align === 'center' || r.align === 'right' ? r.align : 'left',
    x: num(r.x, 0),
    y: num(r.y, 0),
  };
}

/**
 * Where each line goes and the box round them all, with `measure` giving a line's width at the spec's size. Lines are
 * the text split at line breaks; an empty text still has one (empty) line, so its caret has somewhere to be.
 */
export function layoutText(spec: TextSpec, measure: (line: string) => number): { lines: { text: string; x: number; y: number; width: number }[]; box: { x: number; y: number; w: number; h: number } } {
  const step = spec.size * LINE_HEIGHT;
  const rows = spec.text.split('\n');
  const widths = rows.map((l) => measure(l));
  const w = Math.max(spec.size * 0.5, ...widths);
  const left = spec.align === 'left' ? spec.x : spec.align === 'center' ? spec.x - w / 2 : spec.x - w;
  const lines = rows.map((text, i) => {
    const lw = widths[i]!;
    const x = spec.align === 'left' ? left : spec.align === 'center' ? left + (w - lw) / 2 : left + w - lw;
    return { text, x, y: spec.y + i * step, width: lw };
  });
  return { lines, box: { x: left, y: spec.y, w, h: rows.length * step } };
}

let measurer: CanvasRenderingContext2D | null = null;
const ctx = () => (measurer ??= document.createElement('canvas').getContext('2d')!);

/** The text's box in the picture (needs a browser). */
export function textBox(spec: TextSpec): { x: number; y: number; w: number; h: number } {
  const g = ctx();
  g.font = fontOf(spec);
  return layoutText(spec, (l) => g.measureText(l).width).box;
}

/** Draws the text on `g` (the layer's canvas, cleared first by the caller). */
export function drawText(g: CanvasRenderingContext2D, spec: TextSpec): void {
  g.save();
  g.font = fontOf(spec);
  g.fillStyle = spec.color;
  g.textBaseline = 'top';
  const { lines } = layoutText(spec, (l) => g.measureText(l).width);
  // The line's letters sit in the middle of its height.
  const pad = (spec.size * (LINE_HEIGHT - 1)) / 2;
  for (const l of lines) g.fillText(l.text, l.x, l.y + pad);
  g.restore();
}
