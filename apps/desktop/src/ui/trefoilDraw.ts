import type { TrefoilDot } from './trefoil';

/**
 * Draws the living trefoil as one ribbon, the way the mark is drawn: where the loop passes over itself, the near pass
 * cuts a small gap in the far one. The loop is many short pieces, far ones first; each first clears a band a little
 * wider than itself (the gap), then draws itself, a hair longer than it is so no seam shows between pieces. Every
 * piece is opaque: how lit it is comes in its colour (`colourOf`), mixed toward the page, never as see-through
 * strokes, which would bead where pieces meet.
 */
export function drawTrefoilRibbon(
  ctx: CanvasRenderingContext2D,
  path: readonly TrefoilDot[],
  box: { cx: number; cy: number; scale: number; width: number },
  colourOf: (dot: TrefoilDot, level: number) => string,
): void {
  const n = path.length;
  const pieces = path.map((a, i) => ({ a, b: path[(i + 1) % n]!, z: (a.z + path[(i + 1) % n]!.z) / 2 }));
  pieces.sort((p, q) => p.z - q.z);
  ctx.lineCap = 'butt';
  ctx.globalAlpha = 1;
  for (const { a, b } of pieces) {
    const x1 = box.cx + a.x * box.scale, y1 = box.cy + a.y * box.scale;
    const x2 = box.cx + b.x * box.scale, y2 = box.cy + b.y * box.scale;
    const len = Math.hypot(x2 - x1, y2 - y1) || 1;
    const ex = ((x2 - x1) / len) * 0.6, ey = ((y2 - y1) / len) * 0.6;
    const w = box.width * (a.size + b.size) / 2;
    ctx.globalCompositeOperation = 'destination-out';
    ctx.lineWidth = w * 1.6;
    ctx.beginPath(); ctx.moveTo(x1, y1); ctx.lineTo(x2, y2); ctx.stroke();
    ctx.globalCompositeOperation = 'source-over';
    ctx.strokeStyle = colourOf(a, Math.max(0.12, Math.min(1, (a.level + b.level) / 2)));
    ctx.lineWidth = w;
    ctx.beginPath(); ctx.moveTo(x1 - ex, y1 - ey); ctx.lineTo(x2 + ex, y2 + ey); ctx.stroke();
  }
  ctx.globalCompositeOperation = 'source-over';
}

/** "rgb(r, g, b)" or "rgba(…)" as numbers; null for anything else. */
export function rgbOf(colour: string): [number, number, number, number] | null {
  const m = /rgba?\(\s*([\d.]+)[,\s]+([\d.]+)[,\s]+([\d.]+)(?:[,\s/]+([\d.]+))?/.exec(colour);
  return m ? [Number(m[1]), Number(m[2]), Number(m[3]), m[4] === undefined ? 1 : Number(m[4])] : null;
}

/** `ink` mixed toward `page` as a piece dims (level 1 is all ink). */
export function inkAt(ink: [number, number, number], page: [number, number, number], level: number): string {
  const mix = (i: number) => Math.round(page[i]! + (ink[i]! - page[i]!) * level);
  return `rgb(${mix(0)}, ${mix(1)}, ${mix(2)})`;
}

/** The page colour behind an element: the first ancestor with a background. */
export function pageBehind(el: Element): [number, number, number] {
  for (let at: Element | null = el; at; at = at.parentElement) {
    const rgb = rgbOf(getComputedStyle(at).backgroundColor);
    if (rgb && rgb[3] > 0.5) return [rgb[0], rgb[1], rgb[2]];
  }
  return window.matchMedia?.('(prefers-color-scheme: dark)').matches ? [18, 18, 20] : [255, 255, 255];
}

/** Rough perceptual lightness (0..1) of an sRGB colour, to dim Mobius's colour toward the page. */
export function lightnessOf([r, g, b]: [number, number, number]): number {
  const lin = (v: number) => { const c = v / 255; return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4; };
  return Math.cbrt(0.2126 * lin(r) + 0.7152 * lin(g) + 0.0722 * lin(b));
}
