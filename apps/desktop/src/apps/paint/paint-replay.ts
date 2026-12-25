/** Paints a drawing's marks (paint-marks.ts) with the brushes they were made with: how in-between drawings get their pixels. */
import { loadBrush, stampDabs, type LoadedBrush } from './paint-brush';
import { clipRect, dabsAlong, hexToRgb, type Dab } from './paint-doc';
import { bucketMask } from './paint-bucket';
import type { FillMark, LineMark, Mark } from './paint-marks';
import { MediaStroke, seeded } from './paint-media';

const canvasOf = (w: number, h: number) => { const c = document.createElement('canvas'); c.width = w; c.height = h; return c; };

function line(g: CanvasRenderingContext2D, m: LineMark, w: number, h: number, seed: number, brushes: Map<string, LoadedBrush>): void {
  const widest = m.points.reduce((n, p) => Math.max(n, p[2]), 1), reach = widest * (0.5 + m.brush.scatter) + 3;
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  for (const [x, y] of m.points) { x0 = Math.min(x0, x); y0 = Math.min(y0, y); x1 = Math.max(x1, x); y1 = Math.max(y1, y); }
  // Only the part of the picture the line is on, in whole pixels.
  const r = clipRect({ x0: x0 - reach, y0: y0 - reach, x1: x1 + reach, y1: y1 + reach }, w, h);
  if (!r) return;
  const dab = ([x, y, width, pressure]: LineMark['points'][number]): Dab => ({ x, y, width, pressure });
  let last = dab(m.points[0]!);
  let { dabs, carry } = dabsAlong(last, last, 0, m.brush.spacing);
  const all = [...dabs];
  for (const p of m.points.slice(1)) {
    const to = dab(p);
    ({ dabs, carry } = dabsAlong(last, to, carry, m.brush.spacing));
    for (const d of dabs) all.push(d);
    last = to;
  }
  const over = canvasOf(r.w, r.h), og = over.getContext('2d')!, M = m.brush.media;
  if (M) {
    const under = M.medium === 'oil' && M.mix > 0 ? g.getImageData(r.x, r.y, r.w, r.h).data : null;
    const stroke = new MediaStroke(r, { ...M, flow: m.brush.flow / 100 }, hexToRgb(m.color) ?? [0, 0, 0], under, seed);
    stroke.draw(m.brush.pressureOpacity ? all : all.map((d) => ({ ...d, pressure: 1 })));
    og.putImageData(new ImageData(stroke.out, r.w, r.h), 0, 0);
  } else {
    const key = JSON.stringify([m.brush, m.color, m.erase]);
    let brush = brushes.get(key);
    if (!brush) brushes.set(key, brush = loadBrush(m.brush, m.color, m.erase));
    stampDabs(og, brush, all.map((d) => ({ ...d, x: d.x - r.x, y: d.y - r.y })), seeded(seed));
  }
  g.save();
  g.globalAlpha = m.alpha;
  g.globalCompositeOperation = m.erase ? 'destination-out' : 'source-over';
  g.drawImage(over, r.x, r.y);
  g.restore();
}

function fill(g: CanvasRenderingContext2D, m: FillMark, w: number, h: number): void {
  g.save();
  g.globalAlpha = m.alpha;
  const got = bucketMask(g.getImageData(0, 0, w, h).data, w, h, m.at[0], m.at[1], m.tolerance, m.gap);
  let n = 0;
  if (got) for (let i = 0; i < got.mask.length; i++) if (got.mask[i]) n++;
  if (got && n > m.area * 0.55 && n < m.area * 1.7) {
    // The lines still hold it in: filled as the paint bucket did.
    const [r, gr, b] = hexToRgb(m.color) ?? [0, 0, 0], { x0, y0, x1, y1 } = got.box, bw = x1 - x0, bh = y1 - y0;
    const img = new ImageData(bw, bh);
    for (let y = 0; y < bh; y++) for (let x = 0; x < bw; x++) if (got.mask[(y0 + y) * w + x0 + x]) img.data.set([r, gr, b, 255], (y * bw + x) * 4);
    const over = canvasOf(bw, bh);
    over.getContext('2d')!.putImageData(img, 0, 0);
    g.drawImage(over, x0, y0);
  } else if (m.shape.length > 2) {
    // They have come apart, and it would run out: its own outline instead, moved along, under the lines.
    g.globalCompositeOperation = 'destination-over';
    g.fillStyle = m.color; g.strokeStyle = m.color; g.lineWidth = 2; g.lineJoin = 'round';
    g.beginPath();
    for (const [x, y] of m.shape) g.lineTo(x + 0.5, y + 0.5);
    g.closePath(); g.fill(); g.stroke();
  }
  g.restore();
}

/** `marks` painted on `canvas`, from nothing. */
export function paintMarks(canvas: HTMLCanvasElement, marks: readonly Mark[]): void {
  const g = canvas.getContext('2d', { willReadFrequently: true })!, brushes = new Map<string, LoadedBrush>();
  g.clearRect(0, 0, canvas.width, canvas.height);
  marks.forEach((m, i) => (m.kind === 'line' ? line(g, m, canvas.width, canvas.height, i + 1, brushes) : fill(g, m, canvas.width, canvas.height)));
}
