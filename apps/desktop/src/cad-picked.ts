/**
 * Which faces of the built part belong to one of its shapes, so the chosen shape can be colored in the view. The part
 * comes back from the host as one solid, so a triangle counts as the shape's when its middle lies on the shape's own
 * surface: its outside where it adds, the walls it leaves where it cuts.
 */
import { expandOutline } from './cad-sketch';
import { copiesOf, intoShape, isFinish, localBox, type PartMesh, type Shape, type Vec3 } from './cad-format';

type Flat = [number, number];
/** More than this and choosing a shape would be felt; its box is drawn instead. */
const MOST = 400_000;

function toEdge([x, y]: Flat, a: Flat, b: Flat): number {
  const dx = b[0] - a[0], dy = b[1] - a[1];
  const t = Math.max(0, Math.min(1, ((x - a[0]) * dx + (y - a[1]) * dy) / (dx * dx + dy * dy || 1)));
  return Math.hypot(x - a[0] - t * dx, y - a[1] - t * dy);
}
const toOutline = (p: Flat, line: readonly Flat[]) => Math.min(...line.map((a, i) => toEdge(p, a, line[(i + 1) % line.length]!)));
function inside([x, y]: Flat, line: readonly Flat[]): boolean {
  let is = false;
  for (let i = 0, j = line.length - 1; i < line.length; j = i++) {
    const a = line[i]!, b = line[j]!;
    if (a[1] > y !== b[1] > y && x < ((b[0] - a[0]) * (y - a[1])) / (b[1] - a[1]) + a[0]) is = !is;
  }
  return is;
}

/** How far a point is outside a box (inside: less than nothing) whose edges are rounded by `r`, measured from its middle. */
function toRounded(p: readonly number[], half: readonly number[], r: number): number {
  const round = Math.min(r, ...half);
  const q = p.map((v, i) => Math.abs(v) - half[i]! + round);
  return Math.hypot(...q.map((v) => Math.max(v, 0))) + Math.min(Math.max(...q), 0) - round;
}

/** Tells whether a point in the shape's own frame lies on its surface, within `near`; null for a shape it cannot tell. */
function surfaceOf(s: Shape, near: number): ((p: Vec3) => boolean) | null {
  const { min, max } = localBox(s);
  const between = (z: number) => z > min[2] - near && z < max[2] + near;
  const atEnd = (z: number) => Math.abs(z - min[2]) < near || Math.abs(z - max[2]) < near;
  switch (s.kind) {
    case 'box': {
      const half = max.map((v, i) => (v - min[i]!) / 2);
      if (s.round && s.edges === 'upright') return ([x, y, z]) => { const out = toRounded([x, y], half.slice(0, 2), s.round!); return between(z) && out < near && (out > -near || atEnd(z)); };
      return (p) => Math.abs(toRounded(p.map((v, i) => v - (min[i]! + max[i]!) / 2), half, s.round ?? 0)) < near;
    }
    case 'cylinder': {
      const r = s.r ?? 10, top = s.r2 ?? r, h = s.h ?? 20;
      if (s.round && top === r) return ([x, y, z]) => Math.abs(toRounded([Math.hypot(x, y), z - h / 2], [r, h / 2], s.round!)) < near;
      return ([x, y, z]) => { const out = Math.hypot(x, y) - (r + ((top - r) * z) / h); return between(z) && out < near && (out > -near || atEnd(z)); };
    }
    case 'sphere': { const r = s.r ?? 10; return ([x, y, z]) => Math.abs(Math.hypot(x, y, z - r) - r) < near; }
    case 'torus': { const t = Math.min(s.tube ?? 4, s.r ?? 15), r = s.r ?? 15; return ([x, y, z]) => Math.abs(Math.hypot(Math.hypot(x, y) - r, z - t) - t) < near; }
    case 'prism': {
      const line = expandOutline(s.points ?? [], s.bulges);
      return line.length < 3 ? null : ([x, y, z]) => between(z) && (toOutline([x, y], line) < near || (atEnd(z) && inside([x, y], line)));
    }
    case 'turned': {
      const line = expandOutline(s.points ?? [], s.bulges);
      return line.length < 3 ? null : ([x, y, z]) => toOutline([Math.hypot(x, y), z], line) < near;
    }
    case 'gear': {
      const h = s.h ?? 10, m = s.m ?? 1, pitch = ((s.teeth ?? 20) * m) / 2, from = s.inside ? pitch - m : pitch - 1.25 * m;
      return ([x, y, z]) => { const r = Math.hypot(x, y); return between(z) && r < max[0] + near && r > (s.inside || !atEnd(z) ? from - near : -1) && z < h + near; };
    }
    default: return null;
  }
}

/** The part's triangles (by number) that are the shape's, in any of its copies; in an assembly, only its own component's. */
export function facesOf(mesh: PartMesh, s: Shape): Set<number> {
  const found = new Set<number>();
  if (isFinish(s) || s.hidden) return found;
  const { min, max } = localBox(s);
  // Round shapes come back as flat facets, whose middles sit a little inside the true surface.
  const on = surfaceOf(s, Math.max(0.02, Math.min(max[0] - min[0], max[1] - min[1], max[2] - min[2]) * 0.012));
  const copies = copiesOf(s);
  const T = mesh.triangles, P = mesh.positions;
  const own = mesh.components?.find((c) => c.id === (s.in ?? ''));
  if (mesh.components && !own) return found;
  if (!on || ((own?.count ?? T.length / 3) * copies.length) > MOST) return found;
  for (let t = own?.first ?? 0, end = own ? own.first + own.count : T.length / 3; t < end; t++) {
    const [a, b, c] = [T[t * 3]! * 3, T[t * 3 + 1]! * 3, T[t * 3 + 2]! * 3] as Vec3;
    const mid = [0, 1, 2].map((i) => (P[a + i]! + P[b + i]! + P[c + i]!) / 3) as Vec3;
    if (copies.some((copy) => on(intoShape(s, copy.back(mid))))) found.add(t);
  }
  return found;
}
