/**
 * An assembly as it is looked at: how its components take the light, where they go when it is taken apart, how they
 * turn as it runs, and which one is under the pointer. Only the view moves them: the file has them put together.
 */
import { hitTriangle } from './cad-face';
import { FINISH_LOOKS, PART_COLOUR, partColour, type BuiltComponent, type Component, type Part, type PartMesh, type Vec3 } from './cad-format';
import { apartId } from '../../common/basics/apart-id';

/** A 4 × 4 matrix, column by column, that turns and moves. */
export type Pose = Float32Array;
export const STILL: Pose = new Float32Array([1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1]);

export interface ComponentLook { colour: string; metal: number; rough: number }
export function lookOfComponent(part: Part, id: string): ComponentLook {
  const c = part.components?.find((x) => x.id === id);
  // A copy looks like what it copies unless it says otherwise.
  const from = c?.like ? part.components?.find((x) => x.id === c.like) : undefined;
  const finish = FINISH_LOOKS[c?.finish ?? from?.finish ?? 'plastic'];
  const own = c?.colour ?? from?.colour ?? (c?.finish ?? from?.finish ? finish.colour : undefined) ?? (c ? part.shapes.find((s) => s.in === (c.like ?? c.id))?.colour : partColour(part));
  return { colour: own ?? PART_COLOUR, metal: finish.metal, rough: finish.rough };
}

/**
 * How far each component goes when the assembly is all apart: as its own `apart` says; else they are stacked upwards in
 * the order they stand, each clear of the one below, the middle one staying where it is.
 */
export function apartOf(part: Part, built: readonly BuiltComponent[]): Map<string, Vec3> {
  const out = new Map<string, Vec3>();
  const free: BuiltComponent[] = [];
  for (const b of built) { const own = part.components?.find((c) => c.id === b.id)?.apart; if (own) out.set(b.id, own); else free.push(b); }
  const tall = Math.max(1, ...built.map((b) => b.max[2])) - Math.min(0, ...built.map((b) => b.min[2]));
  const gap = tall * 0.06;
  const order = free.filter((b) => b.count > 0).sort((a, b) => a.min[2] + a.max[2] - b.min[2] - b.max[2]);
  let top = -Infinity;
  const up = order.map((b) => { const at = Math.max(b.min[2], top + gap); top = at + b.max[2] - b.min[2]; return at - b.min[2]; });
  const middle = up[Math.floor(up.length / 2)] ?? 0;
  order.forEach((b, i) => out.set(b.id, [0, 0, up[i]! - middle]));
  // Lifted so that the lowest stands where the assembly stood.
  const solid = built.filter((b) => b.count > 0), floor = Math.min(...solid.map((b) => b.min[2])), lowest = Math.min(...solid.map((b) => b.min[2] + (out.get(b.id)?.[2] ?? 0)));
  if (solid.length && lowest !== floor) for (const [id, v] of out) out.set(id, [v[0], v[1], v[2] + floor - lowest]);
  return out;
}

/** Where a component is, `apart` of the way out (0 to 1) and with the machine turned `turned` times. */
export function poseOf(c: Component | undefined, way: Vec3 | undefined, apart: number, turned: number): Pose {
  const runs = turned ? c?.runs : undefined;
  if (!runs && (!apart || !way)) return STILL;
  const a = (runs?.turns ?? 0) * turned * 2 * Math.PI, b = (runs?.orbits ?? 0) * turned * 2 * Math.PI;
  const [x, y] = runs?.about ?? [0, 0];
  // About its own axis first, then round the middle, then out.
  const cs = Math.cos(a + b), sn = Math.sin(a + b), cb = Math.cos(b), sb = Math.sin(b);
  const mx = cb * x - sb * y - (cs * x - sn * y), my = sb * x + cb * y - (sn * x + cs * y);
  const [dx, dy, dz] = way ?? [0, 0, 0];
  return new Float32Array([cs, sn, 0, 0, -sn, cs, 0, 0, 0, 0, 1, 0, mx + dx * apart, my + dy * apart, dz * apart, 1]);
}
export const posed = (m: Pose, p: Vec3): Vec3 => [m[0]! * p[0] + m[4]! * p[1] + m[8]! * p[2] + m[12]!, m[1]! * p[0] + m[5]! * p[1] + m[9]! * p[2] + m[13]!, m[2]! * p[0] + m[6]! * p[1] + m[10]! * p[2] + m[14]!];
/** A place (or, with `way`, a direction) in the world back in the component's own. */
export function unposed(m: Pose, p: Vec3, way = false): Vec3 {
  const q: Vec3 = way ? p : [p[0] - m[12]!, p[1] - m[13]!, p[2] - m[14]!];
  return [m[0]! * q[0] + m[1]! * q[1] + m[2]! * q[2], m[4]! * q[0] + m[5]! * q[1] + m[6]! * q[2], m[8]! * q[0] + m[9]! * q[1] + m[10]! * q[2]];
}

/** The box round the components as they are posed, to frame them in the view. */
export function posedBox(mesh: PartMesh, pose: (id: string) => Pose): { min: Vec3; max: Vec3 } {
  if (!mesh.components) return mesh;
  const min: Vec3 = [Infinity, Infinity, Infinity], max: Vec3 = [-Infinity, -Infinity, -Infinity];
  for (const c of mesh.components) for (let i = 0; i < 8; i++) {
    const p = posed(pose(c.id), [i & 1 ? c.max[0] : c.min[0], i & 2 ? c.max[1] : c.min[1], i & 4 ? c.max[2] : c.min[2]]);
    for (let k = 0; k < 3; k++) { min[k] = Math.min(min[k]!, p[k]!); max[k] = Math.max(max[k]!, p[k]!); }
  }
  return mesh.components.length ? { min, max } : mesh;
}

/** The component under a ray, and the triangle met (its place in `triangles`), as they are posed. */
export function hitComponent(mesh: PartMesh, pose: (id: string) => Pose, o: Vec3, d: Vec3): { id: string; tri: number } | null {
  let best: { id: string; tri: number; far: number } | null = null;
  for (const c of mesh.components ?? []) {
    const m = pose(c.id), from = unposed(m, o), way = unposed(m, d, true);
    // Its box first: most components are nowhere near the ray.
    let near = 0, far = Infinity;
    for (let k = 0; k < 3; k++) { const i = 1 / (way[k] || 1e-12), a = (c.min[k]! - from[k]!) * i, b = (c.max[k]! - from[k]!) * i; near = Math.max(near, Math.min(a, b)); far = Math.min(far, Math.max(a, b)); }
    if (near > far || (best && near > best.far)) continue;
    const own: PartMesh = { ...mesh, triangles: mesh.triangles.subarray(c.first * 3, (c.first + c.count) * 3) };
    const tri = hitTriangle(own, from, way);
    if (tri === null) continue;
    const P = mesh.positions, [a, b, q] = [0, 1, 2].map((k) => { const i = own.triangles[tri + k]! * 3; return [P[i]!, P[i + 1]!, P[i + 2]!] as Vec3; }) as [Vec3, Vec3, Vec3];
    const u = b.map((v, k) => v - a[k]!) as Vec3, v = q.map((w, k) => w - a[k]!) as Vec3;
    const n: Vec3 = [u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]];
    const t = (n[0] * (a[0] - from[0]) + n[1] * (a[1] - from[1]) + n[2] * (a[2] - from[2])) / (n[0] * way[0] + n[1] * way[1] + n[2] * way[2]);
    if (!best || t < best.far) best = { id: c.id, tri: c.first * 3 + tri, far: t };
  }
  return best && { id: best.id, tri: best.tri };
}

/** An id no component has. */
export function freshComponent(part: Part, name = 'Component'): Component {
  const used = new Set(part.components?.map((c) => c.id)), names = new Set(part.components?.map((c) => c.name));
  let k = 1;
  while (names.has(k === 1 ? name : `${name} ${k}`)) k += 1;
  return { id: apartId('c', (part.components?.length ?? 0) + 1, used), name: k === 1 ? name : `${name} ${k}` };
}
