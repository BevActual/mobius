/**
 * Paint's selections and transforms (docs/design/paint.md, round 3).
 *
 * A selection is a mask the picture's size: a canvas whose alpha is how selected each pixel is (soft at an ellipse's
 * edge). Painting, filling, clearing and moving keep inside it. Its outline (the dashed line) is traced along the
 * pixels' edges where the mask crosses half.
 *
 * A transform is a `Placement`: where the lifted pixels' centre goes, how much they are scaled, and how far turned.
 * The pure parts (flood fill, outline, bounds, handle drags) are tested in paint-select.test.ts.
 */

export type SelectMode = 'replace' | 'add' | 'subtract' | 'intersect';
/** Shift adds, Alt takes away, both keep only the overlap (as in Photoshop). */
export const modeOf = (shift: boolean, alt: boolean): SelectMode => (shift && alt ? 'intersect' : shift ? 'add' : alt ? 'subtract' : 'replace');

export type SelectShape = 'rect' | 'ellipse' | 'lasso';
export interface Box { x: number; y: number; w: number; h: number }

/**
 * The pixels like the one at (`x`, `y`): within `tolerance` (0 to 255, on each of red, green, blue and alpha), and
 * touching it when `contiguous`, else anywhere in the picture. `data` is RGBA; returns 255 for each pixel taken.
 */
export function floodMask(data: Uint8ClampedArray, w: number, h: number, x: number, y: number, tolerance: number, contiguous: boolean): Uint8Array {
  const out = new Uint8Array(w * h);
  x = Math.floor(x); y = Math.floor(y);
  if (x < 0 || y < 0 || x >= w || y >= h) return out;
  const at = (y * w + x) * 4;
  const r = data[at]!, g = data[at + 1]!, b = data[at + 2]!, a = data[at + 3]!;
  const like = (i: number) => {
    const p = i * 4;
    // Fully see-through pixels are alike whatever colour they hold.
    if (a === 0 && data[p + 3]! <= tolerance) return true;
    return Math.abs(data[p]! - r) <= tolerance && Math.abs(data[p + 1]! - g) <= tolerance && Math.abs(data[p + 2]! - b) <= tolerance && Math.abs(data[p + 3]! - a) <= tolerance;
  };
  if (!contiguous) {
    for (let i = 0; i < w * h; i++) if (like(i)) out[i] = 255;
    return out;
  }
  // A scanline fill: each run along a row at once, then the rows above and below it.
  const seen = new Uint8Array(w * h);
  const stack = [y * w + x];
  while (stack.length) {
    const i = stack.pop()!;
    if (seen[i]) continue;
    if (!like(i)) { seen[i] = 1; continue; }
    const row = Math.floor(i / w);
    let left = i, right = i;
    while (left % w > 0 && !seen[left - 1] && like(left - 1)) left--;
    while (right % w < w - 1 && !seen[right + 1] && like(right + 1)) right++;
    for (let j = left; j <= right; j++) {
      seen[j] = 1; out[j] = 255;
      if (row > 0 && !seen[j - w] && like(j - w)) stack.push(j - w);
      if (row < h - 1 && !seen[j + w] && like(j + w)) stack.push(j + w);
    }
  }
  return out;
}

/** The smallest box holding every pixel whose alpha (each `stride`th value from `offset`) is at least `min`. */
export function alphaBounds(data: ArrayLike<number>, w: number, h: number, stride = 4, offset = 3, min = 1): Box | null {
  let x0 = w, y0 = h, x1 = -1, y1 = -1;
  for (let y = 0; y < h; y++) {
    const row = y * w;
    for (let x = 0; x < w; x++) {
      if (data[(row + x) * stride + offset]! >= min) {
        if (x < x0) x0 = x;
        if (x > x1) x1 = x;
        if (y < y0) y0 = y;
        y1 = y;
      }
    }
  }
  return x1 < 0 ? null : { x: x0, y: y0, w: x1 - x0 + 1, h: y1 - y0 + 1 };
}

/**
 * The selection's outline as line pieces along the pixels' edges, flat (x0, y0, x1, y1, …): wherever a pixel inside
 * (alpha at least half) meets one outside. Pieces along a row or a column are joined.
 */
export function maskEdges(data: ArrayLike<number>, w: number, h: number, stride = 4, offset = 3): number[] {
  const inside = (x: number, y: number) => x >= 0 && y >= 0 && x < w && y < h && data[(y * w + x) * stride + offset]! >= 128;
  const out: number[] = [];
  for (let y = 0; y <= h; y++) {
    let start = -1;
    for (let x = 0; x <= w; x++) {
      const edge = x < w && inside(x, y - 1) !== inside(x, y);
      if (edge && start < 0) start = x;
      if (!edge && start >= 0) { out.push(start, y, x, y); start = -1; }
    }
  }
  for (let x = 0; x <= w; x++) {
    let start = -1;
    for (let y = 0; y <= h; y++) {
      const edge = y < h && inside(x - 1, y) !== inside(x, y);
      if (edge && start < 0) start = y;
      if (!edge && start >= 0) { out.push(x, start, x, y); start = -1; }
    }
  }
  return out;
}

/** Where lifted pixels go: their centre in the picture, their scale on each side (negative flips) and turn (radians). */
export interface Placement { x: number; y: number; sx: number; sy: number; angle: number }
export const placementOf = (b: Box): Placement => ({ x: b.x + b.w / 2, y: b.y + b.h / 2, sx: 1, sy: 1, angle: 0 });
export const isUnmoved = (t: Placement, b: Box): boolean => {
  const p = placementOf(b);
  return Math.abs(t.x - p.x) < 1e-6 && Math.abs(t.y - p.y) < 1e-6 && t.sx === 1 && t.sy === 1 && Math.abs(t.angle) < 1e-9;
};

const turn = (x: number, y: number, a: number): [number, number] => [x * Math.cos(a) - y * Math.sin(a), x * Math.sin(a) + y * Math.cos(a)];

/** The lifted pixels' corners in the picture: top left, top right, bottom right, bottom left (before any flip). */
export function cornersOf(t: Placement, w: number, h: number): [number, number][] {
  return ([[-1, -1], [1, -1], [1, 1], [-1, 1]] as const).map(([cx, cy]) => {
    const [dx, dy] = turn((cx * w * Math.abs(t.sx)) / 2, (cy * h * Math.abs(t.sy)) / 2, t.angle);
    return [t.x + dx, t.y + dy];
  });
}
/** The box the placed pixels cover, rounded out to whole pixels. */
export function placedBounds(t: Placement, w: number, h: number): Box {
  const c = cornersOf(t, w, h);
  const xs = c.map((p) => p[0]), ys = c.map((p) => p[1]);
  const x0 = Math.floor(Math.min(...xs)), y0 = Math.floor(Math.min(...ys));
  return { x: x0, y: y0, w: Math.ceil(Math.max(...xs)) - x0, h: Math.ceil(Math.max(...ys)) - y0 };
}
/** Where a point of the picture goes when box `b`'s pixels are placed by `t`. */
export function placedAt(t: Placement, b: Box, x: number, y: number): [number, number] {
  const [dx, dy] = turn((x - b.x - b.w / 2) * t.sx, (y - b.y - b.h / 2) * t.sy, t.angle);
  return [t.x + dx, t.y + dy];
}
/** A point of the picture in the placement's own frame: from its centre, turned back. */
export function toLocal(t: Placement, px: number, py: number): [number, number] {
  return turn(px - t.x, py - t.y, -t.angle);
}

/**
 * The placement after a handle is dragged to (`px`, `py`): `hx` and `hy` are which side (−1, 0 or 1) the handle is on,
 * and the opposite side stays where it is. A corner keeps the shape's proportions unless `free`.
 */
export function dragHandle(t: Placement, w: number, h: number, hx: number, hy: number, px: number, py: number, free: boolean): Placement {
  const [lx, ly] = toLocal(t, px, py);
  const ax = Math.abs(t.sx), ay = Math.abs(t.sy);
  // The fixed side, in the placement's frame.
  const fx = (-hx * w * ax) / 2, fy = (-hy * h * ay) / 2;
  let nx = hx ? Math.max(1, hx * (lx - fx)) / w : ax;
  let ny = hy ? Math.max(1, hy * (ly - fy)) / h : ay;
  if (hx && hy && !free) {
    const r = Math.max(nx / ax, ny / ay);
    nx = ax * r; ny = ay * r;
  }
  const cx = hx ? fx + (hx * w * nx) / 2 : 0, cy = hy ? fy + (hy * h * ny) / 2 : 0;
  const [dx, dy] = turn(cx, cy, t.angle);
  return { ...t, x: t.x + dx, y: t.y + dy, sx: Math.sign(t.sx || 1) * nx, sy: Math.sign(t.sy || 1) * ny };
}

/** The turn after the pointer moved from `from` to `to` around the centre, from `start`; `snap` keeps to 15° steps. */
export function turnTo(t: Placement, start: number, from: { x: number; y: number }, to: { x: number; y: number }, snap: boolean): number {
  const a = start + Math.atan2(to.y - t.y, to.x - t.x) - Math.atan2(from.y - t.y, from.x - t.x);
  if (!snap) return a;
  const step = Math.PI / 12;
  return Math.round(a / step) * step;
}

/** Whether (`x`, `y`) is inside the polygon `points`. */
export function insidePolygon(points: readonly [number, number][], x: number, y: number): boolean {
  let inside = false;
  for (let i = 0, j = points.length - 1; i < points.length; j = i++) {
    const [xi, yi] = points[i]!, [xj, yj] = points[j]!;
    if ((yi > y) !== (yj > y) && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) inside = !inside;
  }
  return inside;
}

/** Degrees, for the transform bar ("15°"). */
export const degrees = (a: number): number => {
  const d = Math.round((a * 180) / Math.PI) % 360;
  return d > 180 ? d - 360 : d <= -180 ? d + 360 : d;
};

// The canvas side: these need a browser.

/** A selection ready to use: its mask, the box it covers and its outline. */
export interface Selection { mask: HTMLCanvasElement; bounds: Box; edges: number[] }

const blank = (w: number, h: number) => { const c = document.createElement('canvas'); c.width = w; c.height = h; return c; };

/** The selection a mask makes, or none when nothing in it is selected. */
export function selectionOf(mask: HTMLCanvasElement): Selection | null {
  const d = mask.getContext('2d')!.getImageData(0, 0, mask.width, mask.height).data;
  const bounds = alphaBounds(d, mask.width, mask.height, 4, 3, 1);
  if (!bounds) return null;
  return { mask, bounds, edges: maskEdges(d, mask.width, mask.height) };
}

/** A shape drawn as a mask the picture's size. */
export function shapeMask(w: number, h: number, shape: SelectShape, points: readonly [number, number][]): HTMLCanvasElement {
  const c = blank(w, h);
  const g = c.getContext('2d')!;
  g.fillStyle = '#000';
  g.beginPath();
  if (shape === 'lasso') {
    points.forEach(([x, y], i) => (i ? g.lineTo(x, y) : g.moveTo(x, y)));
    g.closePath();
  } else {
    const [a, b] = [points[0]!, points[points.length - 1]!];
    const x = Math.round(Math.min(a[0], b[0])), y = Math.round(Math.min(a[1], b[1]));
    const rw = Math.round(Math.max(a[0], b[0])) - x, rh = Math.round(Math.max(a[1], b[1])) - y;
    if (shape === 'rect') g.rect(x, y, rw, rh);
    else g.ellipse(x + rw / 2, y + rh / 2, rw / 2, rh / 2, 0, 0, Math.PI * 2);
  }
  g.fill();
  return c;
}

/** A mask from 0/255 values, one per pixel. */
export function maskFrom(values: Uint8Array, w: number, h: number): HTMLCanvasElement {
  const c = blank(w, h);
  const img = new ImageData(w, h);
  for (let i = 0; i < values.length; i++) img.data[i * 4 + 3] = values[i]!;
  c.getContext('2d')!.putImageData(img, 0, 0);
  return c;
}

/** The selection after `shape` joins it in `mode`. */
export function combine(was: Selection | null, shape: HTMLCanvasElement, mode: SelectMode): Selection | null {
  if (mode === 'replace' || (!was && mode === 'add')) return selectionOf(shape);
  if (!was) return null;
  const c = blank(shape.width, shape.height);
  const g = c.getContext('2d')!;
  g.drawImage(was.mask, 0, 0);
  g.globalCompositeOperation = mode === 'add' ? 'source-over' : mode === 'subtract' ? 'destination-out' : 'destination-in';
  g.drawImage(shape, 0, 0);
  return selectionOf(c);
}

/** Everything, or everything but `was`. */
export function selectAll(w: number, h: number, but?: Selection | null): Selection | null {
  const c = blank(w, h);
  const g = c.getContext('2d')!;
  g.fillRect(0, 0, w, h);
  if (but) { g.globalCompositeOperation = 'destination-out'; g.drawImage(but.mask, 0, 0); }
  return selectionOf(c);
}

/** Keeps only what is inside the selection on `g`, within `area` (the whole canvas when not given). */
export function clipTo(g: CanvasRenderingContext2D, sel: Selection, area?: Box): void {
  g.save();
  if (area) { g.beginPath(); g.rect(area.x, area.y, area.w, area.h); g.clip(); }
  g.globalAlpha = 1;
  g.globalCompositeOperation = 'destination-in';
  g.drawImage(sel.mask, 0, 0);
  g.restore();
}

/** Sets `g` to draw a `w` × `h` image placed by `t` (its top left at 0, 0). */
export function applyPlacement(g: CanvasRenderingContext2D, t: Placement, w: number, h: number): void {
  g.translate(t.x, t.y);
  g.rotate(t.angle);
  g.scale(t.sx, t.sy);
  g.translate(-w / 2, -h / 2);
}
