import type { TrefoilDot } from './trefoil';

export type Rgb = [number, number, number];

/** Where a band lies at one size: its places in pixels, how wide it is there, which are under a crossing, and its pieces with the far ones first. */
export interface RibbonLayout { px: number[]; py: number[]; w: number[]; hidden: boolean[]; pieces: { i: number; k: number; z: number }[] }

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
  { px, py, w, pieces }: RibbonLayout,
  colourOf: (dot: TrefoilDot, level: number) => string,
): void {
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

/** Works out where the band lies in `box`. It compares every place with every other, so keep it and use it again. */
export function ribbonLayout(path: readonly TrefoilDot[], box: { cx: number; cy: number; scale: number; band: number }): RibbonLayout {
  const n = path.length;
  const px = path.map((d) => box.cx + d.x * box.scale);
  const py = path.map((d) => box.cy + d.y * box.scale);
  const w = path.map((d) => box.band * d.width * d.size);
  // The mark's gap: a little under half of the band, between the rounded end and the pass on top.
  const gap = box.band * 0.46;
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
  return { px, py, w, hidden, pieces };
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

/**
 * Draws the band as one smooth body: the same loop and gaps as the logo, a soft highlight along the side the light
 * falls on (`gloss`, 0 at rest, so the logo stays flat), and a faint glow of its own color round it (`glow`).
 */
export function drawFluidBand(
  ctx: CanvasRenderingContext2D,
  path: readonly TrefoilDot[],
  box: { cx: number; cy: number; scale: number; band: number },
  colorOf: (dot: TrefoilDot) => string,
  look: { gloss: number; glow: number },
  layout: RibbonLayout,
): void {
  drawTrefoilRibbon(ctx, path, layout, colorOf);
  const { hidden } = layout;
  if (look.gloss > 0.02) {
    // Only over the band already drawn, so the highlight never leaves it or fills a gap.
    ctx.globalCompositeOperation = 'source-atop';
    // Each stretch between two crossings is one filled shape, thickest where the band faces the light (up and to the
    // left) and closing to nothing at its ends: one smooth reflection, with no seams.
    const n = path.length;
    const first = hidden.indexOf(true);
    let run: number[] = [];
    for (let step = 1; step <= n && first >= 0; step++) {
      const i = (first + step) % n;
      if (!hidden[i]) { run.push(i); continue; }
      if (run.length > 4) reflect(ctx, run.map((at) => path[at]!), box, look.gloss);
      run = [];
    }
    ctx.globalCompositeOperation = 'source-over';
  }
  if (look.glow > 0.02) {
    ctx.save();
    ctx.globalCompositeOperation = 'destination-over';
    ctx.globalAlpha = look.glow;
    ctx.filter = `blur(${(box.scale * 0.13).toFixed(1)}px)`;
    const { a, d } = ctx.getTransform();
    ctx.drawImage(ctx.canvas, 0, 0, ctx.canvas.width / a, ctx.canvas.height / d);
    ctx.restore();
  }
}

/** One reflection along a stretch of the band. */
function reflect(ctx: CanvasRenderingContext2D, run: readonly TrefoilDot[], box: { cx: number; cy: number; scale: number; band: number }, gloss: number): void {
  const last = run.length - 1;
  const spots = run.map((d, i) => {
    const a = run[Math.max(0, i - 1)]!, b = run[Math.min(last, i + 1)]!;
    const long = Math.hypot(b.x - a.x, b.y - a.y) || 1;
    const nx = (b.y - a.y) / long, ny = -(b.x - a.x) / long;
    const facing = nx * -0.5 + ny * -0.85;
    const end = Math.sin((Math.PI * i) / last) ** 0.5;
    const off = box.band * d.width * 0.22 * facing;
    return { x: box.cx + d.x * box.scale + nx * off, y: box.cy + d.y * box.scale + ny * off, nx, ny, half: box.band * 0.17 * Math.abs(facing) * end };
  });
  for (const [wide, alpha] of [[1, 0.2], [0.62, 0.2], [0.3, 0.24]] as const) {
    ctx.fillStyle = `rgba(255, 255, 255, ${(alpha * gloss).toFixed(3)})`;
    ctx.beginPath();
    spots.forEach((s, i) => (i ? ctx.lineTo(s.x + s.nx * s.half * wide, s.y + s.ny * s.half * wide) : ctx.moveTo(s.x + s.nx * s.half * wide, s.y + s.ny * s.half * wide)));
    for (let i = last; i >= 0; i--) ctx.lineTo(spots[i]!.x - spots[i]!.nx * spots[i]!.half * wide, spots[i]!.y - spots[i]!.ny * spots[i]!.half * wide);
    ctx.fill();
  }
}
