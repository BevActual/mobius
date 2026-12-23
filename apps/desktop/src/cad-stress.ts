/**
 * CAD's stress check: where a part is held, where it is pushed and what it is made of, kept in its file as `stress`, and
 * the answer the host works out from them (crates/mobius-stress) made ready to draw.
 */
import type { CadStressData } from '@mobius/shared';
import type { Finish, Part, PartMesh, StressPlace, StressSetup, Vec3 } from './cad-format';

/** What a part may be made of: stiffness `e` (MPa), how it thins as it is pulled `nu`, and the stress it bends for good at (MPa). Typical values, on the low side where makers differ. */
export const MATERIALS = [
  { name: 'Steel', e: 210000, nu: 0.3, yields: 235 }, { name: 'Stainless steel', e: 193000, nu: 0.29, yields: 215 },
  { name: 'Aluminum 6061', e: 69000, nu: 0.33, yields: 276 }, { name: 'Aluminum, cast', e: 72000, nu: 0.33, yields: 165 },
  { name: 'Brass', e: 97000, nu: 0.34, yields: 125 }, { name: 'Titanium', e: 114000, nu: 0.34, yields: 880 },
  { name: 'PLA', e: 3500, nu: 0.36, yields: 50 }, { name: 'PETG', e: 2100, nu: 0.38, yields: 45 }, { name: 'ABS', e: 2200, nu: 0.35, yields: 40 },
  { name: 'Nylon', e: 1700, nu: 0.39, yields: 45 }, { name: 'Polycarbonate', e: 2400, nu: 0.37, yields: 62 },
] as const;
/** The plastics are mostly printed, and a print is weaker between its layers. */
export const PRINTED: ReadonlySet<string> = new Set(['PLA', 'PETG', 'ABS', 'Nylon', 'Polycarbonate']);
const OF_FINISH: Record<Finish, string> = { plastic: 'ABS', steel: 'Steel', polished: 'Steel', black: 'Steel', paint: 'Steel', cast: 'Aluminum, cast', brass: 'Brass', rubber: 'Nylon' };
const material = (name: string) => ({ ...(MATERIALS.find((m) => m.name === name) ?? MATERIALS[0]) });

/** The component whose shapes are checked: the one named, or the first; none in a part of one piece. */
export function checkedOf(part: Part, chosen?: string | null, before = part.stress?.of): string | undefined {
  const all = part.components;
  const c = all?.find((x) => x.id === chosen) ?? all?.find((x) => x.id === before) ?? all?.[0];
  return c && (c.like ?? c.id);
}
/** A check with nothing held or pushed yet, in what the part looks to be made of. */
export function newStress(part: Part, of?: string): StressSetup {
  const c = part.components?.find((x) => x.id === of);
  return { ...(c ? { of: c.id } : {}), material: material(c ? OF_FINISH[c.finish ?? 'plastic'] : 'PLA'), held: [], loads: [] };
}
export const setMaterial = (s: StressSetup, name: string): void => { s.material = material(name); };

/** The solid that is checked as a part of its own, whole and where it was drawn. */
export function checkedPart(part: Part, setup: StressSetup): Part {
  const { of, ...stress } = setup;
  return { ...oneSolid(part, of), stress };
}
/** One component as a part of its own, whole and where it was drawn; or the part itself. */
export function oneSolid(part: Part, of?: string): Part {
  const shapes = of ? part.shapes.filter((s) => s.in === of).map(({ in: _in, ...s }) => s) : part.shapes;
  return { version: 1, shapes, ...(part.params ? { params: part.params } : {}) };
}

const dot = (a: Vec3, b: Vec3) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const sub = (a: Vec3, b: Vec3): Vec3 => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const cross = (a: Vec3, b: Vec3): Vec3 => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const by = (a: Vec3, k: number): Vec3 => [a[0] * k, a[1] * k, a[2] * k];
const unit = (a: Vec3): Vec3 => by(a, 1 / (Math.hypot(...a) || 1));

export const DIRECTIONS = [
  { value: 'into', label: 'Into the face' }, { value: 'out', label: 'Out of the face' }, { value: 'down', label: 'Down' }, { value: 'up', label: 'Up' },
  { value: 'left', label: 'Left' }, { value: 'right', label: 'Right' }, { value: 'front', label: 'To the front' }, { value: 'back', label: 'To the back' },
] as const;
export type Direction = (typeof DIRECTIONS)[number]['value'] | 'own';
const WAYS: Record<Exclude<Direction, 'into' | 'out' | 'own'>, Vec3> = { down: [0, 0, -1], up: [0, 0, 1], left: [-1, 0, 0], right: [1, 0, 0], front: [0, -1, 0], back: [0, 1, 0] };
const wayOf = (p: StressPlace, d: Direction): Vec3 => (d === 'own' ? unit(p.force ?? [0, 0, -1]) : d === 'into' ? by(unit(p.way), -1) : d === 'out' ? unit(p.way) : WAYS[d]);

/** How hard a face is pushed, and which way in words; `own` when it is none of those named. */
export function pushOf(p: StressPlace): { newtons: number; direction: Direction } {
  const f = p.force ?? [0, 0, 0], newtons = Math.hypot(...f);
  const direction = DIRECTIONS.find((d) => dot(wayOf(p, d.value), unit(f)) > 0.99999)?.value ?? 'own';
  return { newtons: Math.round(newtons * 1000) / 1000, direction };
}
export const pushed = (p: StressPlace, newtons: number, direction: Direction): StressPlace => ({ ...p, force: by(wayOf(p, direction), Math.max(0.001, newtons)) });

/** Faces that meet at less than this many degrees are one, as the check has it (SMOOTH there). */
const SMOOTH = 30;
/** How far a point is from a triangle. */
function away(p: Vec3, a: Vec3, b: Vec3, c: Vec3): number {
  const n = unit(cross(sub(b, a), sub(c, a)));
  const inside = [[a, b], [b, c], [c, a]].every(([s, e]) => dot(cross(sub(e!, s!), sub(p, s!)), n) >= 0);
  if (inside) return Math.abs(dot(sub(p, a), n));
  return Math.min(...[[a, b], [b, c], [c, a]].map(([s, e]) => { const d = sub(e!, s!), t = Math.max(0, Math.min(1, dot(sub(p, s!), d) / (dot(d, d) || 1))); return Math.hypot(...sub(p, [s![0] + d[0] * t, s![1] + d[1] * t, s![2] + d[2] * t])); }));
}
/** The built part's triangles as faces are found on it: which way each looks, and those beside it. */
export interface Faces { normals: Vec3[]; beside: number[][]; corners: (t: number) => [Vec3, Vec3, Vec3] }
export function facesFrom(m: Pick<PartMesh, 'positions' | 'triangles'>): Faces {
  const P = m.positions, T = m.triangles, n = T.length / 3;
  const at = (i: number): Vec3 => [P[i * 3]!, P[i * 3 + 1]!, P[i * 3 + 2]!];
  const corners = (t: number): [Vec3, Vec3, Vec3] => [at(T[t * 3]!), at(T[t * 3 + 1]!), at(T[t * 3 + 2]!)];
  // The exact kernel gives each face corners of its own, so a corner is known by its place.
  const names = new Map<string, number>(), named = (i: number) => { const k = at(i).map((v) => Math.round(v * 2000)).join(); const had = names.get(k); if (had !== undefined) return had; names.set(k, names.size); return names.size - 1; };
  const own = Array.from({ length: P.length / 3 }, (_, i) => named(i)), edges = new Map<string, number[]>();
  const normals: Vec3[] = [], beside: number[][] = [];
  for (let t = 0; t < n; t++) {
    const [a, b, c] = corners(t);
    normals.push(unit(cross(sub(b, a), sub(c, a))));
    beside.push([]);
    for (let k = 0; k < 3; k++) {
      const x = own[T[t * 3 + k]!]!, y = own[T[t * 3 + ((k + 1) % 3)]!]!, key = x < y ? `${x},${y}` : `${y},${x}`, had = edges.get(key);
      if (!had) { edges.set(key, [t]); continue; }
      for (const o of had) { beside[t]!.push(o); beside[o]!.push(t); }
      had.push(t);
    }
  }
  return { normals, beside, corners };
}
/** The face a place is on, as the check finds it: the nearest triangle looking that way, and all that carry on smoothly from it. */
export function faceOf(f: Faces, p: StressPlace): Set<number> {
  const way = unit(p.way), out = new Set<number>();
  let first = -1, best = Infinity;
  f.normals.forEach((n, t) => { const d = away(p.at, ...f.corners(t)) + (dot(n, way) > 0.8 ? 0 : 1e6); if (d < best) { best = d; first = t; } });
  if (first < 0) return out;
  const least = Math.cos((SMOOTH * Math.PI) / 180), todo = [first];
  out.add(first);
  while (todo.length) { const t = todo.pop()!; for (const o of f.beside[t]!) if (!out.has(o) && dot(f.normals[t]!, f.normals[o]!) > least) { out.add(o); todo.push(o); } }
  return out;
}

export interface StressAnswer {
  positions: Float32Array;
  triangles: Uint32Array;
  /** At each corner, in MPa. */
  stress: Float32Array;
  /** How far each corner moves, in mm. */
  moved: Float32Array;
  most: number;
  mostAt: Vec3;
  furthest: number;
  /** How many times the load it would take to bend it for good. */
  safety: number;
}
const bytes = (b64: string): ArrayBuffer => Uint8Array.from(atob(b64), (c) => c.charCodeAt(0)).buffer;
export const readStress = (d: CadStressData): StressAnswer => ({
  positions: new Float32Array(bytes(d.positions)), triangles: new Uint32Array(bytes(d.triangles)), stress: new Float32Array(bytes(d.stress)), moved: new Float32Array(bytes(d.moved)),
  most: d.most, mostAt: d.mostAt, furthest: d.furthest, safety: d.safety,
});

/** How many times larger the bend is drawn, so it can be seen: a round number that moves it about a twelfth of the part's size. */
export function bendScale(a: StressAnswer): number {
  const [lo, hi] = boxOf(a.positions), want = (Math.max(...hi.map((v, i) => v - lo[i]!)) / 12) / (a.furthest || 1);
  if (!Number.isFinite(want) || want <= 1) return 1;
  const ten = 10 ** Math.floor(Math.log10(want));
  return Math.max(1, ([5, 2, 1].find((k) => k * ten <= want) ?? 1) * ten);
}
function boxOf(P: Float32Array): [Vec3, Vec3] {
  const lo: Vec3 = [Infinity, Infinity, Infinity], hi: Vec3 = [-Infinity, -Infinity, -Infinity];
  for (let i = 0; i < P.length; i++) { const k = i % 3, v = P[i]!; if (v < lo[k]!) lo[k] = v; if (v > hi[k]!) hi[k] = v; }
  return [lo, hi];
}
/** The answer as a mesh to draw, bent `times` over, with how stressed each corner is from 0 to 1. */
export function stressMesh(a: StressAnswer, times: number): { mesh: PartMesh; heat: Float32Array } {
  const positions = a.positions.map((v, i) => v + a.moved[i]! * times), [min, max] = boxOf(positions);
  return { mesh: { positions, triangles: a.triangles, volume: 0, min, max, problems: [], pieces: 1, overhang: 0, base: 0 }, heat: a.stress.map((s) => Math.min(1, s / (a.most || 1))) };
}

/** What the answer means, in words. */
export function verdictOf(safety: number): { says: string; how: 'good' | 'close' | 'bad' } {
  if (safety < 1) return { says: 'It would bend for good', how: 'bad' };
  if (safety < 2) return { says: 'It holds, with little to spare', how: 'close' };
  return { says: 'It holds', how: 'good' };
}
/** A number at the precision a check deserves: three figures. */
export const three = (x: number): string => (x >= 1000 ? Math.round(x).toLocaleString('en-US') : x === 0 ? '0' : x < 0.001 ? 'under 0.001' : String(Number(x.toPrecision(3))));
