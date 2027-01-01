/** The chosen shape's sizes as they stand beside it in the view: where each line runs on screen, and what it measures. */
import { copyBoxes, type Shape, type Vec3 } from './cad-format';
import type { ExprKey } from './cad-params';
import { eyeOf, viewProj, type Camera } from './cad-view';

export type DimId = 'width' | 'depth' | 'height' | 'across';
export interface Dim {
  id: DimId; label: string;
  /** Before the number: across a round shape. */
  mark?: string;
  value: number; sum?: ExprKey; set: (s: Shape, v: number) => void;
}
type Dot = [number, number];
/** A line from `a` to `b` standing off the shape's edge `from`, `to`, with its number at `at`. */
export interface DrawnDim extends Dim { a: Dot; b: Dot; from: Dot; to: Dot; at: Dot }

/** A shape's own sizes that a line can show. What has none (a brought-in mesh, a turned side) keeps to the Inspector. */
export function dimsOf(s: Shape): Dim[] {
  const height = (value: number, sum: ExprKey, label = 'Height'): Dim => ({ id: 'height', label, value, sum, set: (x, v) => { if (sum === 'h') x.h = v; else if (x.size) x.size[2] = v; } });
  switch (s.kind) {
    case 'box': {
      const [w, d, h] = s.size ?? [20, 20, 20];
      return [{ id: 'width', label: 'Width', value: w, sum: 'size.0', set: (x, v) => { if (x.size) x.size[0] = v; } }, { id: 'depth', label: 'Depth', value: d, sum: 'size.1', set: (x, v) => { if (x.size) x.size[1] = v; } }, height(h, 'size.2')];
    }
    case 'cylinder': return [{ id: 'across', label: 'Across', mark: '⌀', value: 2 * (s.r ?? 10), set: (x, v) => { x.r = v / 2; } }, height(s.h ?? 20, 'h')];
    case 'sphere': return [{ id: 'across', label: 'Across', mark: '⌀', value: 2 * (s.r ?? 10), set: (x, v) => { x.r = v / 2; } }];
    case 'prism': return [height(s.h ?? 10, 'h', s.down ? 'Depth' : 'Height')];
    default: return [];
  }
}

/** A point of the part on screen, in pixels from the view's top left; null behind the eye. */
export function onScreen(m: Float32Array, w: number, h: number, p: Vec3): Dot | null {
  const at = (row: number) => m[row]! * p[0] + m[4 + row]! * p[1] + m[8 + row]! * p[2] + m[12 + row]!;
  const depth = at(3);
  return depth > 0 ? [((at(0) / depth + 1) / 2) * w, ((1 - at(1) / depth) / 2) * h] : null;
}

/** The corners at each edge's ends, by the way the edge runs (cad-format's boxCorners: x, then y, then z). */
const EDGES: Record<'x' | 'y' | 'z', [number, number][]> = { x: [[0, 1], [2, 3]], y: [[0, 2], [1, 3]], z: [[0, 4], [1, 5], [2, 6], [3, 7]] };
const RUNS: Record<DimId, 'x' | 'y' | 'z'> = { width: 'x', depth: 'y', height: 'z', across: 'x' };
const OFF = 20;

/** The lines to draw: each beside the edge nearest the person, off to the shape's outside. One seen end on is left out, unless it is being typed in. */
export function drawDims(s: Shape, cam: Camera, w: number, h: number, typing: DimId | null = null): DrawnDim[] {
  return lines(dimsOf(s), copyBoxes(s)[0]!, cam, w, h, OFF, typing);
}

/** The whole part's width, depth and height, standing further off than a shape's own. */
export function wholeDims(min: Vec3, max: Vec3, cam: Camera, w: number, h: number): DrawnDim[] {
  const box = Array.from({ length: 8 }, (_, i): Vec3 => [i & 1 ? max[0] : min[0], i & 2 ? max[1] : min[1], i & 4 ? max[2] : min[2]]);
  const set = () => undefined;
  return lines([{ id: 'width', label: 'Width', value: max[0] - min[0], set }, { id: 'depth', label: 'Depth', value: max[1] - min[1], set }, { id: 'height', label: 'Height', value: max[2] - min[2], set }], box, cam, w, h, 2 * OFF, null);
}

function lines(dims: Dim[], box: readonly Vec3[], cam: Camera, w: number, h: number, off: number, typing: DimId | null): DrawnDim[] {
  if (!dims.length || w < 1 || h < 1) return [];
  const m = viewProj(cam, w / h);
  const eye = eyeOf(cam);
  const corners = box.map((p) => onScreen(m, w, h, p));
  if (corners.some((c) => !c)) return [];
  const c = corners as Dot[];
  const mid: Dot = [c.reduce((n, p) => n + p[0], 0) / 8, c.reduce((n, p) => n + p[1], 0) / 8];
  return dims.flatMap((d) => {
    const run = RUNS[d.id];
    const middle = ([i, j]: [number, number]): Dot => [(c[i]![0] + c[j]![0]) / 2, (c[i]![1] + c[j]![1]) / 2];
    // Up and down: the edge furthest right. Along the floor: the one lowest on screen.
    const best = EDGES[run].reduce((a, b) => { const p = middle(a), q = middle(b); return (run === 'z' ? q[0] > p[0] + 0.5 : q[1] > p[1] + 0.5) ? b : a; });
    const from = c[best[0]]!, to = c[best[1]]!;
    const long = Math.hypot(to[0] - from[0], to[1] - from[1]);
    // Pointing at the person, or nearly: what little shows of it would mislead.
    const way = box[best[1]]!.map((v, i) => v - box[best[0]]![i]!), look = cam.target.map((v, i) => v - eye[i]!);
    const facing = Math.abs(way.reduce((n, v, i) => n + v * look[i]!, 0)) / (Math.hypot(...way) * Math.hypot(...look) || 1);
    if ((long < 16 || facing > 0.96) && d.id !== typing) return [];
    const at = middle(best);
    let out: Dot = long < 1 ? [1, 0] : [-(to[1] - from[1]) / long, (to[0] - from[0]) / long];
    if (out[0] * (at[0] - mid[0]) + out[1] * (at[1] - mid[1]) < 0) out = [-out[0], -out[1]];
    const shift = (p: Dot): Dot => [p[0] + out[0] * off, p[1] + out[1] * off];
    return [{ ...d, from, to, a: shift(from), b: shift(to), at: shift(at) }];
  });
}
