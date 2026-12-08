/**
 * Sketching on a face of a CAD part: the flat face under the pointer found in the built mesh (every triangle on the
 * same plane joined to the one hit), and a frame on it for a drawn shape: its `at` on the face and its `turn` so the
 * shape's own z runs out of the face, x and y lying in it. Seen in the outline drawing as from outside the part, with
 * up the way up runs on the face (world z on an upright face; world y on a level one). A drawn shape on the frame adds
 * onto the face going out, or with `down` cuts into the part going in.
 */
import type { PartMesh, Vec3 } from './cad-format';

type Pt = [number, number];

export interface Face {
  /** Out of the part, unit length. */
  normal: Vec3;
  /** The frame's middle on the face, and its own x and y in the world. */
  origin: Vec3;
  x: Vec3;
  y: Vec3;
  /** The face's edges in the frame (closed loops: the outline and any holes), mm. */
  loops: Pt[][];
  /** Its size along the frame's x and y, mm. */
  size: Pt;
}

const dot = (a: Vec3, b: Vec3) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const cross = (a: Vec3, b: Vec3): Vec3 => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const sub = (a: Vec3, b: Vec3): Vec3 => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const unit = (a: Vec3): Vec3 => { const l = Math.hypot(a[0], a[1], a[2]) || 1; return [a[0] / l, a[1] / l, a[2] / l]; };

function corner(m: PartMesh, i: number): Vec3 {
  return [m.positions[i * 3]!, m.positions[i * 3 + 1]!, m.positions[i * 3 + 2]!];
}

function normalOf(m: PartMesh, t: number): Vec3 {
  const a = corner(m, m.triangles[t]!), b = corner(m, m.triangles[t + 1]!), c = corner(m, m.triangles[t + 2]!);
  return unit(cross(sub(b, a), sub(c, a)));
}

/** The nearest triangle the ray meets in front of it, by its first index in `triangles`. */
export function hitTriangle(m: PartMesh, o: Vec3, d: Vec3): number | null {
  let best = Infinity;
  let tri: number | null = null;
  for (let i = 0; i < m.triangles.length; i += 3) {
    const a = corner(m, m.triangles[i]!), b = corner(m, m.triangles[i + 1]!), c = corner(m, m.triangles[i + 2]!);
    const e1 = sub(b, a), e2 = sub(c, a);
    const h = cross(d, e2);
    const det = dot(e1, h);
    if (Math.abs(det) < 1e-12) continue;
    const f = 1 / det, s = sub(o, a);
    const u = f * dot(s, h);
    if (u < 0 || u > 1) continue;
    const q = cross(s, e1);
    const v = f * dot(d, q);
    if (v < 0 || u + v > 1) continue;
    const t = f * dot(e2, q);
    if (t > 1e-6 && t < best) { best = t; tri = i; }
  }
  return tri;
}

/** The frame's own x and y on a face facing `n`: up the face is world z, or world y on a level face. */
export function frameOf(n: Vec3): { x: Vec3; y: Vec3 } {
  const level = Math.abs(n[2]) > 0.9;
  const up: Vec3 = level ? [0, n[2] > 0 ? 1 : -1, 0] : [0, 0, 1];
  // On the face: up with its part along the normal taken away.
  const y = unit(sub(up, [n[0] * dot(up, n), n[1] * dot(up, n), n[2] * dot(up, n)]));
  return { x: cross(y, n), y };
}

/** The flat face round triangle `t`: every triangle on its plane that touches it, corner to corner. */
export function faceAt(m: PartMesh, t: number): Face {
  const n = normalOf(m, t);
  const d0 = dot(n, corner(m, m.triangles[t]!));
  const scale = Math.max(1, ...m.max.map((v, i) => Math.abs(v - m.min[i]!)));
  const onPlane = (i: number) => {
    if (dot(normalOf(m, i), n) < 0.9999) return false;
    return [0, 1, 2].every((k) => Math.abs(dot(n, corner(m, m.triangles[i + k]!)) - d0) < 1e-4 * scale);
  };
  // Triangles by corner, to walk from one to the next.
  const byCorner = new Map<number, number[]>();
  for (let i = 0; i < m.triangles.length; i += 3) for (let k = 0; k < 3; k++) {
    const c = m.triangles[i + k]!;
    (byCorner.get(c) ?? byCorner.set(c, []).get(c)!).push(i);
  }
  const inFace = new Set<number>([t]);
  const todo = [t];
  while (todo.length) {
    const i = todo.pop()!;
    for (let k = 0; k < 3; k++) for (const j of byCorner.get(m.triangles[i + k]!) ?? []) {
      if (!inFace.has(j) && onPlane(j)) { inFace.add(j); todo.push(j); }
    }
  }
  // Its edges: those only one of its triangles has.
  const edges = new Map<string, [number, number]>();
  for (const i of inFace) for (let k = 0; k < 3; k++) {
    const a = m.triangles[i + k]!, b = m.triangles[i + ((k + 1) % 3)]!;
    const back = `${b}-${a}`;
    if (edges.has(back)) edges.delete(back);
    else edges.set(`${a}-${b}`, [a, b]);
  }
  const next = new Map<number, number>();
  for (const [a, b] of edges.values()) next.set(a, b);
  const { x, y } = frameOf(n);
  const flat = (p: Vec3): Pt => [dot(p, x), dot(p, y)];
  const loops3: number[][] = [];
  const left = new Set(next.keys());
  for (const start of next.keys()) {
    if (!left.has(start)) continue;
    const loop: number[] = [];
    let c: number | undefined = start;
    while (c !== undefined && left.has(c)) { left.delete(c); loop.push(c); c = next.get(c); }
    if (loop.length >= 3) loops3.push(loop);
  }
  const all = loops3.flat().map((c) => flat(corner(m, c)));
  const lo: Pt = [Math.min(...all.map((p) => p[0])), Math.min(...all.map((p) => p[1]))];
  const hi: Pt = [Math.max(...all.map((p) => p[0])), Math.max(...all.map((p) => p[1]))];
  const mid: Pt = [(lo[0] + hi[0]) / 2, (lo[1] + hi[1]) / 2];
  const origin: Vec3 = [x[0] * mid[0] + y[0] * mid[1] + n[0] * d0, x[1] * mid[0] + y[1] * mid[1] + n[1] * d0, x[2] * mid[0] + y[2] * mid[1] + n[2] * d0];
  const loops = loops3.map((loop) => loop.map((c) => { const p = flat(corner(m, c)); return [p[0] - mid[0], p[1] - mid[1]] as Pt; }));
  return { normal: n, origin, x, y, loops, size: [hi[0] - lo[0], hi[1] - lo[1]] };
}

/** The turn (degrees about x, then y, then z, as cad-format's turnPoint) that takes a shape's x, y, z to these. */
export function turnOfFrame(x: Vec3, y: Vec3, z: Vec3): Vec3 {
  // R's columns are x, y and z; R = Rz · Ry · Rx.
  const r20 = x[2], r21 = y[2], r22 = z[2], r10 = x[1], r00 = x[0], r01 = y[0], r11 = y[1];
  const sy = Math.max(-1, Math.min(1, -r20));
  const deg = (a: number) => (a * 180) / Math.PI;
  if (Math.abs(sy) > 0.99999) return [0, deg(Math.asin(sy)), deg(Math.atan2(-r01, r11))];
  return [deg(Math.atan2(r21, r22)), deg(Math.asin(sy)), deg(Math.atan2(r10, r00))];
}

const round = (v: number, k = 1000) => Math.round(v * k) / k;

/** A drawn shape's place and turn on a face, and a rectangle half the face's size to start from. */
export function sketchOn(face: Face): { at: Vec3; turn: Vec3; points: Pt[] } {
  const turn = turnOfFrame(face.x, face.y, face.normal).map((v) => round(v)) as Vec3;
  const at = face.origin.map((v) => round(v, 100)) as Vec3;
  const w = Math.max(1, round(face.size[0] / 4, 10)), h = Math.max(1, round(face.size[1] / 4, 10));
  return { at, turn, points: [[-w, -h], [w, -h], [w, h], [-w, h]] };
}
