import type { TrefoilDot } from './trefoil';

/**
 * Draws the living trefoil as one band, the way the mark is drawn: where the loop passes under itself it stops short
 * with a rounded end, leaving a small gap either side of the pass on top. Which places are under is worked out each
 * frame from depth (z), so the crossings stay right as the knot tilts and turns over. The loop is many short pieces,
 * far ones first, each opaque with round ends so neighbours meet without a seam: how lit a piece is comes in its
 * colour (`colourOf`), mixed toward the page, never as see-through strokes.
 */
export function drawTrefoilRibbon(
  ctx: CanvasRenderingContext2D,
  path: readonly TrefoilDot[],
  box: { cx: number; cy: number; scale: number; band: number },
  colourOf: (dot: TrefoilDot, level: number) => string,
): void {
  const n = path.length;
  const px = path.map((d) => box.cx + d.x * box.scale);
  const py = path.map((d) => box.cy + d.y * box.scale);
  const w = path.map((d) => box.band * d.width * d.size);
  // The mark's gap: a little under a quarter of the band, between the rounded end and the pass on top.
  const gap = box.band * 0.22;
  const hidden = path.map((d, i) => {
    for (let j = 0; j < n; j++) {
      const e = path[j]!;
      if (e.z <= d.z) continue;
      const along = Math.abs(d.u - e.u);
      if (Math.min(along, 1 - along) < 0.12) continue;
      const reach = (w[i]! + w[j]!) / 2 + gap;
      if (Math.abs(px[i]! - px[j]!) < reach && Math.hypot(px[i]! - px[j]!, py[i]! - py[j]!) < reach) return true;
    }
    return false;
  });
  const pieces: { i: number; k: number; z: number }[] = [];
  for (let i = 0; i < n; i++) {
    const k = (i + 1) % n;
    if (!hidden[i] && !hidden[k]) pieces.push({ i, k, z: (path[i]!.z + path[k]!.z) / 2 });
  }
  pieces.sort((p, q) => p.z - q.z);
  ctx.lineCap = 'round';
  ctx.globalAlpha = 1;
  ctx.globalCompositeOperation = 'source-over';
  for (const { i, k } of pieces) {
    const a = path[i]!, b = path[k]!;
    ctx.strokeStyle = colourOf(a, Math.max(0.12, Math.min(1, (a.level + b.level) / 2)));
    ctx.lineWidth = (w[i]! + w[k]!) / 2;
    ctx.beginPath(); ctx.moveTo(px[i]!, py[i]!); ctx.lineTo(px[k]!, py[k]!); ctx.stroke();
  }
}

/** "rgb(r, g, b)" or "rgba(…)" as numbers; null for anything else. */
export function rgbOf(colour: string): [number, number, number, number] | null {
  const m = /rgba?\(\s*([\d.]+)[,\s]+([\d.]+)[,\s]+([\d.]+)(?:[,\s/]+([\d.]+))?/.exec(colour);
  if (m) return [Number(m[1]), Number(m[2]), Number(m[3]), m[4] === undefined ? 1 : Number(m[4])];
  // What color-mix() comes out as, on glass: "color(srgb 0.2 0.2 0.23 / 0.62)", each part 0 to 1.
  const c = /color\(srgb\s+([\d.]+)\s+([\d.]+)\s+([\d.]+)(?:\s*\/\s*([\d.]+))?/.exec(colour);
  return c ? [Number(c[1]) * 255, Number(c[2]) * 255, Number(c[3]) * 255, c[4] === undefined ? 1 : Number(c[4])] : null;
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
