/**
 * Outlines for the pen tool and boolean groups. A path layer keeps its points as fractions of its own box, so it
 * stretches with the box: `[x, y]` for a corner, `[x, y, inX, inY, outX, outY]` for a smooth point with its two
 * handles. Rectangles, ellipses and paths all become the same plain outline (move, line, curve, close), which SVG and
 * the canvas both draw, so a boolean group looks the same on the canvas and in an export.
 */
import { cornerRadii } from './design-shapes';
export type PathPoint = [number, number] | [number, number, number, number, number, number];
export type BoolOp = 'union' | 'subtract' | 'intersect' | 'exclude';
export const BOOL_OPS: readonly BoolOp[] = ['union', 'subtract', 'intersect', 'exclude'];
export const BOOL_NAME: Record<BoolOp, string> = { union: 'Union', subtract: 'Subtract', intersect: 'Intersect', exclude: 'Exclude' };

export interface Seg { c: 'M' | 'L' | 'C' | 'Z'; p: number[] }
interface Outlined { type: string; x: number; y: number; w: number; h: number; radius: number; corners?: [number, number, number, number]; rotate?: number; points?: PathPoint[]; closed?: boolean }

/** How far a cubic's handles sit to draw a quarter circle. */
const K = 0.5523;

/** A path's points, in px within its box. */
export function pathPoints(n: Pick<Outlined, 'w' | 'h' | 'points'>): PathPoint[] {
  return (n.points ?? []).map((p) => p.map((v, i) => v * (i % 2 === 0 ? n.w : n.h)) as PathPoint);
}

/** The outline through points, curving where a point has handles. */
export function pointSegs(points: readonly PathPoint[], closed: boolean): Seg[] {
  if (points.length === 0) return [];
  const out: Seg[] = [{ c: 'M', p: [points[0]![0], points[0]![1]] }];
  const step = (a: PathPoint, b: PathPoint) => {
    if (a.length === 6 || b.length === 6) out.push({ c: 'C', p: [a.length === 6 ? a[4] : a[0], a.length === 6 ? a[5] : a[1], b.length === 6 ? b[2] : b[0], b.length === 6 ? b[3] : b[1], b[0], b[1]] });
    else out.push({ c: 'L', p: [b[0], b[1]] });
  };
  for (let i = 1; i < points.length; i++) step(points[i - 1]!, points[i]!);
  if (closed && points.length > 2) { step(points[points.length - 1]!, points[0]!); out.push({ c: 'Z', p: [] }); }
  return out;
}

/** A layer's outline within its own box (0, 0 at its top left). */
export function shapeSegs(n: Outlined): Seg[] {
  const { w, h } = n;
  if (n.type === 'path') return pointSegs(pathPoints(n), !!n.closed);
  if (n.type === 'ellipse') {
    const rx = w / 2, ry = h / 2, kx = rx * K, ky = ry * K;
    return [
      { c: 'M', p: [w, ry] },
      { c: 'C', p: [w, ry + ky, rx + kx, h, rx, h] },
      { c: 'C', p: [rx - kx, h, 0, ry + ky, 0, ry] },
      { c: 'C', p: [0, ry - ky, rx - kx, 0, rx, 0] },
      { c: 'C', p: [rx + kx, 0, w, ry - ky, w, ry] },
      { c: 'Z', p: [] },
    ];
  }
  if (n.corners) {
    const [a, b, c, d] = cornerRadii(n);
    return [
      { c: 'M', p: [a, 0] }, { c: 'L', p: [w - b, 0] }, { c: 'C', p: [w - b + b * K, 0, w, b - b * K, w, b] },
      { c: 'L', p: [w, h - c] }, { c: 'C', p: [w, h - c + c * K, w - c + c * K, h, w - c, h] },
      { c: 'L', p: [d, h] }, { c: 'C', p: [d - d * K, h, 0, h - d + d * K, 0, h - d] },
      { c: 'L', p: [0, a] }, { c: 'C', p: [0, a - a * K, a - a * K, 0, a, 0] }, { c: 'Z', p: [] },
    ];
  }
  const r = Math.max(0, Math.min(n.radius, w / 2, h / 2)), k = r * K;
  if (r === 0) return [{ c: 'M', p: [0, 0] }, { c: 'L', p: [w, 0] }, { c: 'L', p: [w, h] }, { c: 'L', p: [0, h] }, { c: 'Z', p: [] }];
  return [
    { c: 'M', p: [r, 0] }, { c: 'L', p: [w - r, 0] }, { c: 'C', p: [w - r + k, 0, w, r - k, w, r] },
    { c: 'L', p: [w, h - r] }, { c: 'C', p: [w, h - r + k, w - r + k, h, w - r, h] },
    { c: 'L', p: [r, h] }, { c: 'C', p: [r - k, h, 0, h - r + k, 0, h - r] },
    { c: 'L', p: [0, r] }, { c: 'C', p: [0, r - k, r - k, 0, r, 0] }, { c: 'Z', p: [] },
  ];
}

/** The outline where the layer sits in its frame: turned about its middle, then moved to its place. */
export function placedSegs(n: Outlined): Seg[] {
  const a = ((n.rotate ?? 0) * Math.PI) / 180, cos = Math.cos(a), sin = Math.sin(a), cx = n.w / 2, cy = n.h / 2;
  const at = (x: number, y: number): [number, number] => [n.x + cx + (x - cx) * cos - (y - cy) * sin, n.y + cy + (x - cx) * sin + (y - cy) * cos];
  return shapeSegs(n).map((s) => {
    const p: number[] = [];
    for (let i = 0; i < s.p.length; i += 2) p.push(...at(s.p[i]!, s.p[i + 1]!));
    return { c: s.c, p };
  });
}

const r2 = (v: number) => Math.round(v * 100) / 100;
/** An outline as SVG path data, which the canvas's Path2D also reads. */
export function segsD(segs: readonly Seg[]): string {
  return segs.map((s) => s.c + s.p.map(r2).join(' ')).join('');
}

/**
 * The box around points drawn in px (corners and handles: a curve never leaves them), and the points as fractions of
 * it, as a path layer keeps them.
 */
export function fitPath(points: readonly PathPoint[]): { x: number; y: number; w: number; h: number; points: PathPoint[] } {
  const xs = points.flatMap((p) => p.filter((_, i) => i % 2 === 0)), ys = points.flatMap((p) => p.filter((_, i) => i % 2 === 1));
  // A whole-pixel box, as other layers have.
  const x = Math.floor(Math.min(...xs) + 1e-6), y = Math.floor(Math.min(...ys) + 1e-6);
  const w = Math.max(1, Math.ceil(Math.max(...xs) - 1e-6) - x), h = Math.max(1, Math.ceil(Math.max(...ys) - 1e-6) - y);
  const f = (v: number) => Math.round(v * 10_000) / 10_000;
  return { x, y, w, h, points: points.map((p) => p.map((v, i) => f(i % 2 === 0 ? (v - x) / w : (v - y) / h)) as PathPoint) };
}

/** The box around layers, as their boolean group fills it. */
export function boundsOf(nodes: readonly { x: number; y: number; w: number; h: number }[]): { x: number; y: number; w: number; h: number } {
  const x = Math.min(...nodes.map((n) => n.x)), y = Math.min(...nodes.map((n) => n.y));
  return { x, y, w: Math.max(...nodes.map((n) => n.x + n.w)) - x, h: Math.max(...nodes.map((n) => n.y + n.h)) - y };
}

/** Whether a layer can take part in a boolean group: something with an outline to fill. */
export const outlined = (type: string) => type === 'rect' || type === 'ellipse' || type === 'path';

/**
 * Points (in px) with one moved by dx, dy: a corner or smooth point with its handles (part 0), or one handle (1 is the
 * in handle, 2 the out), the other handle kept opposite so the point stays smooth.
 */
export function movePathPoint(points: readonly PathPoint[], i: number, part: 0 | 1 | 2, dx: number, dy: number): PathPoint[] {
  return points.map((p, j) => {
    if (j !== i) return p;
    const q = [...p] as number[];
    if (part === 0) { for (let k = 0; k < q.length; k += 2) { q[k] = q[k]! + dx; q[k + 1] = q[k + 1]! + dy; } return q as PathPoint; }
    if (q.length !== 6) return p;
    const m = part === 1 ? 2 : 4, o = part === 1 ? 4 : 2;
    q[m] = q[m]! + dx; q[m + 1] = q[m + 1]! + dy;
    q[o] = 2 * q[0]! - q[m]!; q[o + 1] = 2 * q[1]! - q[m + 1]!;
    return q as PathPoint;
  });
}
