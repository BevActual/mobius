/**
 * Places in 3D: plants, stones or anything else, grown over the ground. A group is the pattern, once; the scene's
 * `places` says what it grows on, how many and how far apart, and where it was painted on or rubbed out. The copies are
 * worked out when the scene is drawn, the same ones every time, so a forest is a few numbers in the file.
 */
import { geometryKey } from './scene-view';
import { KIND_NAMES, freshGroup, freshId, freshName, matrixOf, type Geometry, type SceneDoc, type SceneObject, type Vec3 } from './scene-format';
import { shapeOf } from './scene-modifiers';
import { madeWorlds, worldHeight, type World } from './scene-worlds';

/** A dab of the brush: where on the ground, how wide, and whether it grows there (1) or is rubbed out (-1). */
export type Dab = [x: number, y: number, r: number, way: 1 | -1];
export interface Place {
  /** The group that is the pattern. */
  name: string;
  /** The ids of what it grows on, and of what it keeps off (by so many metres). */
  on: string;
  off?: { id: string; by: number };
  many: number;
  /** Metres between two of them, at least. */
  apart: number;
  /** How much their size varies (0 to 0.9), and how many degrees they lean at most. */
  vary: number;
  lean: number;
  /** Fewer where the ground is steep. */
  flat?: boolean;
  seed?: number;
  /** Which of the group's objects make one plant, where it holds more than one kind; else all of them do. */
  kinds?: string[][];
  paint?: Dab[];
}
export const MOST = 20_000;
/** Triangles one place may come to: past it, fewer copies are drawn. */
const MOST_TRIANGLES = 400_000;
const MAX_DABS = 2000;

const num = (v: unknown, d: number, lo: number, hi: number) => (typeof v === 'number' && Number.isFinite(v) ? Math.min(hi, Math.max(lo, v)) : d);
/** The places as the file has them: only of groups and grounds that are there. */
export function readPlaces(v: unknown, objects: readonly SceneObject[]): Place[] {
  const out: Place[] = [], ids = new Set(objects.map((o) => o.id));
  for (const p of Array.isArray(v) ? (v as unknown[]).slice(0, 200) : []) {
    if (!p || typeof p !== 'object') continue;
    const r = p as Record<string, unknown>, name = typeof r.name === 'string' ? r.name.trim() : '';
    if (!objects.some((o) => o.group === name) || typeof r.on !== 'string' || !ids.has(r.on) || out.some((x) => x.name === name)) continue;
    const off = r.off as Record<string, unknown> | undefined;
    const kinds = Array.isArray(r.kinds) ? r.kinds.filter(Array.isArray).map((k) => (k as unknown[]).filter((id): id is string => typeof id === 'string' && ids.has(id))).filter((k) => k.length) : [];
    const paint = Array.isArray(r.paint) ? r.paint.filter((d): d is number[] => Array.isArray(d) && d.length === 4 && d.every((x) => typeof x === 'number' && Number.isFinite(x))).slice(-MAX_DABS).map((d): Dab => [d[0]!, d[1]!, Math.max(0.01, d[2]!), d[3]! < 0 ? -1 : 1]) : [];
    out.push({
      name, on: r.on, ...(off && typeof off.id === 'string' && ids.has(off.id) && off.id !== r.on ? { off: { id: off.id, by: num(off.by, 1, 0, 100) } } : {}),
      many: Math.round(num(r.many, 100, 0, MOST)), apart: num(r.apart, 1, 0, 100), vary: num(r.vary, 0.35, 0, 0.9), lean: num(r.lean, 3, 0, 60),
      ...(r.flat === true ? { flat: true } : {}), ...(typeof r.seed === 'number' ? { seed: Math.round(num(r.seed, 1, 0, 1e9)) } : {}), ...(kinds.length ? { kinds } : {}), ...(paint.length ? { paint } : {}),
    });
  }
  return out;
}

/** Numbers by chance that are the same every time for the same seed. */
export function chance(seed: number): () => number {
  let a = (seed * 2654435761) >>> 0;
  return () => { a = (a + 0x6d2b79f5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}

// ---- The ground. ----
/** An object's triangles seen from above: nine numbers each, in the world. */
function trianglesOf(o: SceneObject): Float64Array {
  const g = shapeOf(o);
  if (!g) return new Float64Array(0);
  const m = matrixOf(o), out = new Float64Array(g.indices.length * 3);
  g.indices.forEach((i, k) => { const x = g.positions[i * 3]!, y = g.positions[i * 3 + 1]!, z = g.positions[i * 3 + 2]!; for (let c = 0; c < 3; c++) out[k * 3 + c] = m[c]! * x + m[4 + c]! * y + m[8 + c]! * z + m[12 + c]!; });
  return out;
}
interface Ground { /** The height at a place and how upright the ground stands there (1 is level), or null beside it. */ at(x: number, y: number): { z: number; up: number } | null; /** A place on it by chance, every square metre as likely. */ pick(a: number, b: number, c: number): [number, number, number, number] | null }
function groundOf(o: SceneObject): Ground {
  const all = trianglesOf(o), tris: number[] = [], sums: number[] = [], ups: number[] = [];
  let sum = 0, lx = Infinity, ly = Infinity, hx = -Infinity, hy = -Infinity;
  for (let i = 0; i < all.length; i += 9) {
    const t = all, ux = t[i + 3]! - t[i]!, uy = t[i + 4]! - t[i + 1]!, uz = t[i + 5]! - t[i + 2]!, vx = t[i + 6]! - t[i]!, vy = t[i + 7]! - t[i + 1]!, vz = t[i + 8]! - t[i + 2]!;
    const nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx, l = Math.hypot(nx, ny, nz);
    if (l < 1e-12 || nz / l < 0.05) continue;
    sum += nz; tris.push(i); sums.push(sum); ups.push(nz / l);
    for (const k of [0, 3, 6]) { lx = Math.min(lx, t[i + k]!); hx = Math.max(hx, t[i + k]!); ly = Math.min(ly, t[i + k + 1]!); hy = Math.max(hy, t[i + k + 1]!); }
  }
  // Triangles by the squares they lie over, to find the one under a place at once.
  const n = Math.max(1, Math.min(200, Math.ceil(Math.sqrt(tris.length)))), cells = new Map<number, number[]>(), w = (hx - lx) / n || 1, h = (hy - ly) / n || 1;
  const cx = (x: number) => Math.max(0, Math.min(n - 1, Math.floor((x - lx) / w))), cy = (y: number) => Math.max(0, Math.min(n - 1, Math.floor((y - ly) / h)));
  tris.forEach((i, k) => {
    const xs = [all[i]!, all[i + 3]!, all[i + 6]!], ys = [all[i + 1]!, all[i + 4]!, all[i + 7]!];
    for (let x = cx(Math.min(...xs)); x <= cx(Math.max(...xs)); x++) for (let y = cy(Math.min(...ys)); y <= cy(Math.max(...ys)); y++) { const c = cells.get(y * n + x); if (c) c.push(k); else cells.set(y * n + x, [k]); }
  });
  return {
    at(x, y) {
      let best: { z: number; up: number } | null = null;
      if (x < lx || x > hx || y < ly || y > hy) return null;
      for (const k of cells.get(cy(y) * n + cx(x)) ?? []) {
        const i = tris[k]!, ax = all[i]!, ay = all[i + 1]!, ux = all[i + 3]! - ax, uy = all[i + 4]! - ay, vx = all[i + 6]! - ax, vy = all[i + 7]! - ay, d = ux * vy - uy * vx, a = ((x - ax) * vy - (y - ay) * vx) / d, b = (ux * (y - ay) - uy * (x - ax)) / d;
        if (a < -1e-9 || b < -1e-9 || a + b > 1 + 1e-9) continue;
        const z = all[i + 2]! + a * (all[i + 5]! - all[i + 2]!) + b * (all[i + 8]! - all[i + 2]!);
        if (!best || z > best.z) best = { z, up: ups[k]! };
      }
      return best;
    },
    pick(a, b, c) {
      if (!tris.length) return null;
      let lo = 0, hi = tris.length - 1;
      const at = a * sum;
      while (lo < hi) { const m = (lo + hi) >> 1; if (sums[m]! < at) lo = m + 1; else hi = m; }
      const i = tris[lo]!, r = Math.sqrt(b), u = r * (1 - c), v = r * c;
      return [0, 1, 2].map((k) => all[i + k]! + u * (all[i + 3 + k]! - all[i + k]!) + v * (all[i + 6 + k]! - all[i + k]!)).concat(ups[lo]!) as [number, number, number, number];
    },
  };
}
/** Whether a place is nearer than `by` to an object, seen from above. */
function nearTo(o: SceneObject, by: number): (x: number, y: number) => boolean {
  const t = trianglesOf(o), box = [Infinity, Infinity, -Infinity, -Infinity];
  for (let i = 0; i < t.length; i += 3) { box[0] = Math.min(box[0]!, t[i]!); box[1] = Math.min(box[1]!, t[i + 1]!); box[2] = Math.max(box[2]!, t[i]!); box[3] = Math.max(box[3]!, t[i + 1]!); }
  const far = by * by, edge = (x: number, y: number, i: number, j: number) => { const ax = t[i]!, ay = t[i + 1]!, ux = t[j]! - ax, uy = t[j + 1]! - ay, k = Math.max(0, Math.min(1, ((x - ax) * ux + (y - ay) * uy) / (ux * ux + uy * uy || 1))); return (x - ax - k * ux) ** 2 + (y - ay - k * uy) ** 2; };
  return (x, y) => {
    if (x < box[0]! - by || x > box[2]! + by || y < box[1]! - by || y > box[3]! + by) return false;
    for (let i = 0; i < t.length; i += 9) {
      if (Math.min(t[i]!, t[i + 3]!, t[i + 6]!) - by > x || Math.max(t[i]!, t[i + 3]!, t[i + 6]!) + by < x) continue;
      const s = [0, 3, 6].map((k) => { const j = i + k, l = i + ((k + 3) % 9); return (t[l]! - t[j]!) * (y - t[j + 1]!) - (t[l + 1]! - t[j + 1]!) * (x - t[j]!); });
      if (s.every((v) => v >= 0) || s.every((v) => v <= 0) || edge(x, y, i, i + 3) < far || edge(x, y, i + 3, i + 6) < far || edge(x, y, i + 6, i) < far) return true;
    }
    return false;
  };
}

// ---- Where each one stands. ----
export interface Spot { x: number; y: number; z: number; turn: number; size: number; /** How far it leans (radians), and which way. */ lean: number; way: number; kind: number }
export function spotsOf(p: Place, ground: SceneObject, off: SceneObject | null): Spot[] {
  const on = groundOf(ground), near = off && p.off ? nearTo(off, p.off.by) : null, rand = chance((p.seed ?? 1) + 1), kinds = Math.max(1, p.kinds?.length ?? 1);
  let spots: Spot[] = [];
  const cell = Math.max(0.02, p.apart), at = (x: number, y: number) => `${Math.floor(x / cell)},${Math.floor(y / cell)}`;
  let grid = new Map<string, Spot[]>();
  const put = (s: Spot) => { spots.push(s); const k = at(s.x, s.y), g = grid.get(k); if (g) g.push(s); else grid.set(k, [s]); };
  const free = (x: number, y: number) => {
    if (!p.apart) return true;
    for (let i = -1; i <= 1; i++) for (let j = -1; j <= 1; j++) for (const s of grid.get(`${Math.floor(x / cell) + i},${Math.floor(y / cell) + j}`) ?? []) if ((s.x - x) ** 2 + (s.y - y) ** 2 < p.apart ** 2) return false;
    return true;
  };
  /** One more, if it may stand there. As many numbers are drawn whether it does or not, so a change here moves nothing there. */
  const grow = (x: number, y: number, z: number, up: number) => {
    const [a, b, c, d, e, f] = [rand(), rand(), rand(), rand(), rand(), rand()] as const;
    if (p.flat && f > Math.max(0, Math.min(1, (up - 0.62) / 0.3))) return;
    if (near?.(x, y) || !free(x, y)) return;
    put({ x, y, z, turn: a * Math.PI * 2, size: 1 + p.vary * (b * 2 - 1), lean: ((c * p.lean) * Math.PI) / 180, way: d * Math.PI * 2, kind: Math.min(kinds - 1, Math.floor(e * kinds)) });
  };
  for (let tries = 0; spots.length < p.many && tries < p.many * 12; tries++) { const q = on.pick(rand(), rand(), rand()); if (!q) break; grow(...q); }
  for (const [x, y, r, way] of p.paint ?? []) {
    if (way < 0) { spots = spots.filter((s) => (s.x - x) ** 2 + (s.y - y) ** 2 > r * r); const all = spots; spots = []; grid = new Map(); all.forEach(put); continue; }
    const more = Math.min(400, Math.ceil((Math.PI * r * r) / Math.max(0.05, p.apart) ** 2 / 1.4));
    for (let i = 0; i < more && spots.length < MOST; i++) { const a = rand() * Math.PI * 2, d = r * Math.sqrt(rand()), px = x + d * Math.cos(a), py = y + d * Math.sin(a), g = on.at(px, py); if (g) grow(px, py, g.z, g.up); }
  }
  return spots;
}

// ---- The copies as one shape for each object of the pattern. ----
interface Pattern { base: Vec3; tall: number }
/** Where a plant stands: the middle of its foot, seen over all its parts. */
export function footOf(parts: readonly SceneObject[]): Pattern {
  const lo: Vec3 = [Infinity, Infinity, Infinity], hi: Vec3 = [-Infinity, -Infinity, -Infinity];
  for (const o of parts) { const t = trianglesOf(o); for (let i = 0; i < t.length; i++) { const k = i % 3; lo[k] = Math.min(lo[k]!, t[i]!); hi[k] = Math.max(hi[k]!, t[i]!); } }
  return lo[0] === Infinity ? { base: [0, 0, 0], tall: 0 } : { base: [(lo[0] + hi[0]) / 2, (lo[1] + hi[1]) / 2, lo[2]], tall: hi[2] - lo[2] };
}
export function copies(o: SceneObject, g: Geometry, { base, tall }: Pattern, spots: readonly Spot[]): NonNullable<SceneObject['mesh']> {
  // Corners at the same place are one, so that the copies are light and shade as the object does.
  const seen = new Map<string, number>(), at: number[] = [], own: number[] = [], m = matrixOf(o);
  for (let i = 0; i < g.positions.length; i += 3) {
    const [x, y, z] = [g.positions[i]!, g.positions[i + 1]!, g.positions[i + 2]!], key = `${Math.round(x * 1e5)},${Math.round(y * 1e5)},${Math.round(z * 1e5)}`;
    let n = seen.get(key);
    if (n === undefined) { n = own.length / 3; seen.set(key, n); for (let c = 0; c < 3; c++) own.push(m[c]! * x + m[4 + c]! * y + m[8 + c]! * z + m[12 + c]! - base[c]!); }
    at.push(n);
  }
  const n = own.length / 3, back = o.scale[0] * o.scale[1] * o.scale[2] < 0, tris = Array.from(g.indices, (i) => at[i]!);
  if (back) for (let t = 0; t + 2 < tris.length; t += 3) [tris[t + 1], tris[t + 2]] = [tris[t + 2]!, tris[t + 1]!];
  const positions = new Float32Array(spots.length * own.length), indices = new Uint32Array(spots.length * tris.length);
  spots.forEach((s, k) => {
    const c = Math.cos(s.turn), d = Math.sin(s.turn), ax = Math.cos(s.way), ay = Math.sin(s.way), cl = Math.cos(s.lean), sl = Math.sin(s.lean), sink = tall * 0.02 * s.size;
    for (let i = 0; i < own.length; i += 3) {
      const x = (own[i]! * c - own[i + 1]! * d) * s.size, y = (own[i]! * d + own[i + 1]! * c) * s.size, z = own[i + 2]! * s.size;
      // Leaning: turned about the level line at right angles to its way.
      const along = x * ax + y * ay, moved = along * cl + z * sl - along, w = k * own.length + i;
      positions[w] = s.x + x + moved * ax; positions[w + 1] = s.y + y + moved * ay; positions[w + 2] = s.z + z * cl - along * sl - sink;
    }
    for (let i = 0; i < tris.length; i++) indices[k * tris.length + i] = tris[i]! + k * n;
  });
  // Read only, and never written to a file: typed lists do what the format's plain ones do.
  return { positions: positions as unknown as number[], indices: indices as unknown as number[] };
}

const placed = (o: SceneObject) => [geometryKey(o), o.at, o.turn, o.scale];
const grownOnce = new Map<string, Map<string, SceneObject['mesh']>>(), spotsOnce = new Map<string, Spot[]>();
const keep = <T>(map: Map<string, T>, key: string, make: () => T, most = 24): T => {
  const had = map.get(key);
  if (had) { map.delete(key); map.set(key, had); return had; }
  const made = make();
  if (map.size >= most) map.delete(map.keys().next().value!);
  map.set(key, made);
  return made;
};
/** Where a place's copies stand, worked out once for the same ground and the same numbers; null when it has no ground. */
export function standing(doc: SceneDoc, p: Place): { key: string; spots: Spot[] } | null {
  const ground = doc.objects.find((o) => o.id === p.on), off = p.off ? doc.objects.find((o) => o.id === p.off!.id) ?? null : null;
  if (!ground || !shapeOf(ground)) return null;
  const { name: _name, ...numbers } = p, key = JSON.stringify([numbers, placed(ground), off && placed(off)]);
  return { key, spots: keep(spotsOnce, key, () => spotsOf(p, ground, off)) };
}
/** The scene with everything grown: each pattern's objects as one shape of all their copies. */
export function grownScene(from: SceneDoc): SceneDoc {
  const doc = madeWorlds(from);
  if (!doc.places?.length) return doc;
  const grown = new Map<string, SceneObject['mesh'] | null>();
  for (const p of doc.places) {
    const got = standing(doc, p), parts = doc.objects.filter((o) => o.group === p.name && o.kind !== 'light' && o.kind !== 'camera');
    if (!got || !parts.length) continue;
    const key = JSON.stringify([got.key, parts.map((o) => [o.id, ...placed(o)])]);
    const meshes = keep(grownOnce, key, () => {
      const kinds = p.kinds?.length ? p.kinds.map((k) => parts.filter((o) => k.includes(o.id))) : [parts];
      const shapes = new Map(parts.map((o) => [o.id, shapeOf(o)])), many = kinds.reduce((n, k) => n + k.reduce((m, o) => m + (shapes.get(o.id)?.indices.length ?? 0) / 3, 0), 0) / kinds.length;
      const spots = got.spots.slice(0, Math.max(1, Math.floor(MOST_TRIANGLES / Math.max(1, many)))), out = new Map<string, SceneObject['mesh']>();
      kinds.forEach((k, i) => { const foot = footOf(k), mine = spots.filter((s) => s.kind === i); for (const o of k) { const g = shapes.get(o.id); if (g && mine.length) out.set(o.id, copies(o, g, foot, mine)); } });
      return out;
    }, 12);
    for (const o of parts) grown.set(o.id, meshes.get(o.id) ?? null);
  }
  if (!grown.size) return doc;
  return { ...doc, objects: doc.objects.flatMap((o) => {
    const mesh = grown.get(o.id);
    if (mesh === undefined) return [o];
    const { modifiers: _modifiers, keys: _keys, falls: _falls, ...rest } = o;
    // Nothing of it grows: it is not seen, but can still be chosen in the list.
    return [mesh ? { ...rest, kind: 'mesh' as const, at: [0, 0, 0] as Vec3, turn: [0, 0, 0] as Vec3, scale: [1, 1, 1] as Vec3, mesh } : { ...o, hidden: true }];
  }) };
}
/** The groups that are patterns of places. */
export const patterns = (doc: SceneDoc): ReadonlySet<string> => new Set((doc.places ?? []).map((p) => p.name));

/** How high the ground is at a place, where things grow; null beside it, or when nothing grows. */
export function heightAt(doc: SceneDoc, x: number, y: number): number | null {
  let high = worldHeight(doc, x, y);
  for (const id of new Set((doc.places ?? []).map((p) => p.on))) {
    const o = doc.objects.find((v) => v.id === id), at = o && shapeOf(o) ? keep(groundsOnce, JSON.stringify(placed(o)), () => groundOf(o), 8).at(x, y) : null;
    if (at && (high === null || at.z > high)) high = at.z;
  }
  return high;
}
const groundsOnce = new Map<string, Ground>();

// ---- Making one. ----
/** What something would grow on: the chosen shape that is widest, else the widest shape that lies more than it stands. */
export function groundFor(doc: SceneDoc, chosen: readonly string[] = []): SceneObject | null {
  const skip = patterns(doc), wide = (o: SceneObject) => {
    if (o.hidden || o.kind === 'light' || o.kind === 'camera' || (o.group && skip.has(o.group))) return 0;
    const t = trianglesOf(o), lo = [Infinity, Infinity, Infinity], hi = [-Infinity, -Infinity, -Infinity];
    for (let i = 0; i < t.length; i++) { const k = i % 3; lo[k] = Math.min(lo[k]!, t[i]!); hi[k] = Math.max(hi[k]!, t[i]!); }
    const [x, y, z] = [0, 1, 2].map((k) => hi[k]! - lo[k]!) as Vec3;
    return Math.min(x, y) > z ? x * y : 0;
  };
  const most = (list: readonly SceneObject[]) => list.map((o) => ({ o, w: wide(o) })).filter((x) => x.w > 0).sort((a, b) => b.w - a.w)[0]?.o ?? null;
  return most(doc.objects.filter((o) => chosen.includes(o.id))) ?? most(doc.objects);
}
export type Grown = 'pines' | 'trees' | 'bushes' | 'grass' | 'flowers' | 'reeds' | 'rocks';
export const GROWN: Record<Grown, { label: string; about: string }> = {
  pines: { label: 'Pines', about: 'Trees, sparse or as a forest' }, trees: { label: 'Leafy trees', about: 'Round crowns, as in a park or an old wood' }, bushes: { label: 'Bushes', about: 'Low and round, in clumps' }, grass: { label: 'Grass', about: 'Tufts, close together' }, flowers: { label: 'Flowers', about: 'White and orange, here and there' }, reeds: { label: 'Reeds', about: 'Tall blades, for the water\'s edge' }, rocks: { label: 'Rocks', about: 'Stones of three shapes' },
};

type Mesh = { positions: number[]; indices: number[] };
/** A pine: skirts of needles one over the other, ragged at the hem. */
function pine(rand: () => number): Mesh {
  const positions: number[] = [], indices: number[] = [], layers = 7, round = 20;
  for (let l = 0; l < layers; l++) {
    const f = l / layers, top = 0.32 + (f + 1.55 / layers) * 1.62, low = 0.32 + f * 1.62, wide = 0.56 * (1 - f * 0.84), first = positions.length / 3, turn = rand() * 6.28;
    positions.push(0, 0, Math.min(2, top));
    for (let i = 0; i < round; i++) { const a = turn + (i / round) * Math.PI * 2, out = i % 2 ? 0.84 : 1; positions.push(Math.cos(a) * wide * out * (0.94 + rand() * 0.12), Math.sin(a) * wide * out * (0.94 + rand() * 0.12), low + (i % 2 ? 0.07 : -0.02) * (1.2 - f) + rand() * 0.02); }
    for (let i = 0; i < round; i++) indices.push(first, first + 1 + i, first + 1 + ((i + 1) % round));
  }
  return { positions, indices };
}
function tuft(rand: () => number, blades = 9): Mesh {
  const positions: number[] = [], indices: number[] = [];
  for (let b = 0; b < blades; b++) {
    const a = rand() * 6.28, r = rand() * 0.07, x = Math.cos(a) * r, y = Math.sin(a) * r, way = a + (rand() - 0.5) * 1.6, tall = 0.17 + rand() * 0.16, bend = 0.05 + rand() * 0.1, wide = 0.01, sx = -Math.sin(way) * wide, sy = Math.cos(way) * wide, n = positions.length / 3;
    const mid = [x + Math.cos(way) * bend * 0.3, y + Math.sin(way) * bend * 0.3, tall * 0.55], tip = [x + Math.cos(way) * bend, y + Math.sin(way) * bend, tall];
    positions.push(x - sx, y - sy, 0, x + sx, y + sy, 0, mid[0]! - sx * 0.8, mid[1]! - sy * 0.8, mid[2]!, mid[0]! + sx * 0.8, mid[1]! + sy * 0.8, mid[2]!, tip[0]!, tip[1]!, tip[2]!);
    indices.push(n, n + 1, n + 3, n, n + 3, n + 2, n + 2, n + 3, n + 4);
  }
  return { positions, indices };
}
/** A ball of eighty faces, pushed in and out: a stone, or a flower's head when it is left round. */
function lump(rand: () => number, rough: number, squash: number, fine = 1): Mesh {
  const g = (1 + Math.sqrt(5)) / 2, unit = (p: number[]) => { const l = Math.hypot(...p); return p.map((v) => v / l); };
  let points = [[-1, g, 0], [1, g, 0], [-1, -g, 0], [1, -g, 0], [0, -1, g], [0, 1, g], [0, -1, -g], [0, 1, -g], [g, 0, -1], [g, 0, 1], [-g, 0, -1], [-g, 0, 1]].map(unit);
  let faces = [[0, 11, 5], [0, 5, 1], [0, 1, 7], [0, 7, 10], [0, 10, 11], [1, 5, 9], [5, 11, 4], [11, 10, 2], [10, 7, 6], [7, 1, 8], [3, 9, 4], [3, 4, 2], [3, 2, 6], [3, 6, 8], [3, 8, 9], [4, 9, 5], [2, 4, 11], [6, 2, 10], [8, 6, 7], [9, 8, 1]];
  for (let k = 0; k < fine; k++) {
    const mids = new Map<string, number>(), mid = (a: number, b: number) => { const key = a < b ? `${a},${b}` : `${b},${a}`; let n = mids.get(key); if (n === undefined) { n = points.length; points.push(unit(points[a]!.map((v, i) => v + points[b]![i]!))); mids.set(key, n); } return n; };
    faces = faces.flatMap(([a, b, c]) => { const x = mid(a!, b!), y = mid(b!, c!), z = mid(c!, a!); return [[a!, x, z], [b!, y, x], [c!, z, y], [x, y, z]]; });
  }
  // Broad dents rather than spikes: each of a few ways is pushed in, and what faces it goes with it.
  const dents = Array.from({ length: 7 }, () => ({ way: unit([rand() - 0.5, rand() - 0.5, rand() - 0.5]), by: 1 - rough * (0.35 + rand() * 0.65) }));
  points = points.map((p) => p.map((v, k) => v * dents.reduce((s, d) => { const along = p.reduce((q, w, i) => q + w * d.way[i]!, 0); return along > d.by ? Math.min(s, d.by / along) : s; }, 1) * (k === 2 ? squash : 1)));
  return { positions: points.flat(), indices: faces.flat() };
}
/** Lumps put together as one shape: a crown of leaves, a bush. */
function crown(rand: () => number, lumps: readonly [x: number, y: number, z: number, r: number][]): Mesh {
  const positions: number[] = [], indices: number[] = [];
  for (const [x, y, z, r] of lumps) {
    const m = lump(rand, 0.3, 0.86, 2), first = positions.length / 3;
    // Uneven all over, as leaves are, rather than round.
    for (let i = 0; i < m.positions.length; i += 3) { const k = r * (0.88 + rand() * 0.24); positions.push(x + m.positions[i]! * k, y + m.positions[i + 1]! * k, z + m.positions[i + 2]! * k); }
    for (const i of m.indices) indices.push(first + i);
  }
  return { positions, indices };
}
/** A trunk that bends a little and parts into boughs. */
function trunk(rand: () => number, tall: number, wide: number, boughs: number): Mesh {
  const positions: number[] = [], indices: number[] = [];
  const limb = (from: Vec3, to: Vec3, r0: number, r1: number) => {
    const n = 7, steps = 3, first = positions.length / 3, bend = [(rand() - 0.5) * 0.12 * tall, (rand() - 0.5) * 0.12 * tall];
    for (let k = 0; k <= steps; k++) { const t = k / steps, b = Math.sin(t * Math.PI), r = r0 + (r1 - r0) * t; for (let i = 0; i < n; i++) { const a = (i / n) * Math.PI * 2; positions.push(from[0] + (to[0] - from[0]) * t + bend[0]! * b + Math.cos(a) * r, from[1] + (to[1] - from[1]) * t + bend[1]! * b + Math.sin(a) * r, from[2] + (to[2] - from[2]) * t); } }
    for (let k = 0; k < steps; k++) for (let i = 0; i < n; i++) { const a = first + k * n + i, b = first + k * n + ((i + 1) % n); indices.push(a, b, b + n, a, b + n, a + n); }
  };
  limb([0, 0, 0], [0, 0, tall], wide, wide * 0.6);
  for (let i = 0; i < boughs; i++) { const a = (i / boughs) * Math.PI * 2 + rand(), out = tall * (0.35 + rand() * 0.2); limb([0, 0, tall * (0.68 + rand() * 0.25)], [Math.cos(a) * out, Math.sin(a) * out, tall * (1.2 + rand() * 0.2)], wide * 0.5, wide * 0.2); }
  return { positions, indices };
}
const mended = (m: Mesh): Mesh => ({ positions: m.positions.map((v) => Math.round(v * 1e4) / 1e4), indices: m.indices });

/** A ready thing to grow, as a group standing at the ground's edge, and how it grows there. */
export function newGrown(doc: SceneDoc, what: Grown, ground: SceneObject, off: SceneObject | null = null): { objects: SceneObject[]; place: Place } {
  const name = freshGroup(doc.objects, GROWN[what].label), objects: SceneObject[] = [], rand = chance(what.length * 7 + 3);
  const add = (part: string, colour: string, mesh: Mesh | null, more: Partial<SceneObject> = {}, rough = 0.85): string => {
    const all = [...doc.objects, ...objects], o: SceneObject = { id: freshId(all), name: freshName(all, part), kind: 'mesh', at: [0, 0, 0], turn: [0, 0, 0], scale: [1, 1, 1], material: { colour, metal: 0, rough }, group: name, ...(mesh ? { mesh: mended(mesh) } : {}), ...more };
    objects.push(o);
    return o.id;
  };
  const kinds: string[][] = [];
  let place: Omit<Place, 'name' | 'on'>;
  if (what === 'pines') {
    ['#1f5a35', '#2a6b3c', '#1b4c31', '#33733a'].forEach((c, i) => kinds.push([add(`Pine ${i + 1}`, c, pine(rand), { smooth: true }), add(`Trunk ${i + 1}`, '#5b3f2a', null, { kind: 'cylinder', at: [0, 0, 0.2], scale: [0.055, 0.055, 0.2] })]));
    // Built two metres tall, stood up as trees are.
    for (const o of objects) { o.at = [0, 0, o.at[2] * 2.2]; o.scale = o.scale.map((v) => v * 2.2) as Vec3; }
    place = { many: 220, apart: 1.8, vary: 0.35, lean: 3, flat: true };
  } else if (what === 'trees') {
    ['#4f7f33', '#5f8f3a', '#3f6f33', '#6d9440'].forEach((c, i) => {
      const tall = 2 + rand() * 0.7, r = 1.25 + rand() * 0.35, lumps: [number, number, number, number][] = [[0, 0, tall + r * 1.25, r]];
      for (let k = 0; k < 4; k++) { const a = (k / 4) * Math.PI * 2 + rand(), out = r * (0.7 + rand() * 0.25); lumps.push([Math.cos(a) * out, Math.sin(a) * out, tall + r * (0.45 + rand() * 0.5), r * (0.62 + rand() * 0.2)]); }
      kinds.push([add(`Tree ${i + 1}`, c, crown(rand, lumps)), add(`Trunk ${i + 1}`, '#5d4a38', trunk(rand, tall, 0.17, 3), { smooth: true }, 0.95)]);
    });
    place = { many: 60, apart: 4, vary: 0.35, lean: 4, flat: true };
  } else if (what === 'bushes') {
    ['#4b7a35', '#5c8a3c'].forEach((c, i) => { const lumps: [number, number, number, number][] = [[0, 0, 0.32, 0.42]]; for (let k = 0; k < 3; k++) { const a = (k / 3) * Math.PI * 2 + rand(); lumps.push([Math.cos(a) * 0.36, Math.sin(a) * 0.36, 0.2 + rand() * 0.08, 0.26 + rand() * 0.1]); } kinds.push([add(`Bush ${i + 1}`, c, crown(rand, lumps))]); });
    place = { many: 80, apart: 1.6, vary: 0.45, lean: 6, flat: true };
  } else if (what === 'reeds') {
    ['#7d8f4a', '#93a05a'].forEach((c, i) => { const m = tuft(rand, 16); kinds.push([add(`Reed ${i + 1}`, c, { positions: m.positions.map((v, k) => (k % 3 === 2 ? v * 4.6 : v * 2.2)), indices: m.indices })]); });
    place = { many: 300, apart: 0.5, vary: 0.35, lean: 8 };
  } else if (what === 'grass') {
    ['#5f9a38', '#78ab41', '#4b8433'].forEach((c, i) => kinds.push([add(`Tuft ${i + 1}`, c, tuft(rand))]));
    place = { many: 6500, apart: 0.08, vary: 0.4, lean: 12, flat: true };
  } else if (what === 'flowers') {
    [['White', '#f6f3ea'], ['Orange', '#f0a13a']].forEach(([label, c]) => kinds.push([add(`${label} heads`, c!, lump(rand, 0.05, 0.7, 0), { at: [0, 0, 0.24], scale: [0.04, 0.04, 0.04], smooth: true }, 0.6), add(`${label} stems`, '#4b8433', tuft(rand, 2), { scale: [0.8, 0.8, 0.95] })]));
    place = { many: 1000, apart: 0.15, vary: 0.3, lean: 10, flat: true };
  } else {
    ['#8e8b87', '#7c7a78', '#9b958c'].forEach((c, i) => kinds.push([add(`Rock ${i + 1}`, c, lump(rand, 0.42, 0.62), { scale: [0.42, 0.34, 0.36] })]));
    place = { many: 40, apart: 1.5, vary: 0.6, lean: 14 };
  }
  // In a row, each kind beside the last, so one can be opened and changed.
  kinds.forEach((ids, i) => { for (const o of objects) if (ids.includes(o.id)) o.at = [Math.round((o.at[0] + i * { pines: 3, trees: 6, bushes: 1.6, grass: 0.5, flowers: 0.3, reeds: 1, rocks: 1.4 }[what]) * 1e4) / 1e4, o.at[1], o.at[2]]; });
  // No more than the ground has room for: a table's grass is not a hill's.
  const t = trianglesOf(ground);
  let room = 0;
  for (let i = 0; i < t.length; i += 9) room += Math.max(0, ((t[i + 3]! - t[i]!) * (t[i + 7]! - t[i + 1]!) - (t[i + 4]! - t[i + 1]!) * (t[i + 6]! - t[i]!)) / 2);
  const each = { pines: 8, trees: 26, bushes: 9, grass: 0.04, flowers: 0.7, reeds: 1.2, rocks: 22 }[what];
  place.many = Math.max(3, Math.min(place.many * (what === 'grass' ? 2 : 3), Math.round(room / each / 10) * 10 || 3));
  return { objects, place: { name, on: ground.id, ...(off ? { off: { id: off.id, by: { pines: 1, trees: 1.6, bushes: 0.6, grass: 0.02, flowers: 0.1, reeds: 0.3, rocks: 0.6 }[what] } } : {}), ...place, kinds } };
}

/** A hill with a path up it: the ground everything else of a ready place grows on. */
export function newHill(doc: SceneDoc, at: [number, number] = [0, 0]): { hill: SceneObject; path: SceneObject } {
  const half = 14, n = 56, positions: number[] = [], indices: number[] = [];
  const bump = (x: number, y: number, cx: number, cy: number, r: number, h: number) => h * Math.exp(-((x - cx) ** 2 + (y - cy) ** 2) / (r * r));
  const height = (x: number, y: number) => bump(x, y, 2.5, 6.5, 5.2, 3.4) + bump(x, y, -7, 9, 5.5, 1.9) + bump(x, y, 9.5, 2, 4.5, 1.1) + 0.12 * Math.sin(x * 0.9 + 1) * Math.cos(y * 0.7) + 0.06 * Math.sin(x * 2.1 + y * 1.7);
  for (let j = 0; j <= n; j++) for (let i = 0; i <= n; i++) { const x = -half + (i / n) * 2 * half, y = -half + (j / n) * 2 * half; positions.push(x, y, height(x, y)); }
  for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) { const a = j * (n + 1) + i, b = a + 1, c = a + n + 2, d = a + n + 1; indices.push(a, b, c, a, c, d); }
  const hill: SceneObject = { id: freshId(doc.objects), name: freshName(doc.objects, 'Hill'), kind: 'mesh', at: [at[0], at[1], 0], turn: [0, 0, 0], scale: [1, 1, 1], smooth: true, material: { ...GROUNDS.meadow }, mesh: mended({ positions, indices }) };
  // The path lies on the hill as it is drawn: straight between the corners of its squares.
  const ground = groundOf({ ...hill, at: [0, 0, 0] }), pp: number[] = [], pi: number[] = [], long = 90, across = 5;
  const line = (t: number): [number, number] => [1.1 * Math.sin(t * 4.4 + 0.4) * (1 - t * 0.35) + t * 2.4, -13.6 + t * 20.4];
  for (let i = 0; i <= long; i++) {
    const t = i / long, [x, y] = line(t), [u, v] = line(t + 0.01), l = Math.hypot(u - x, v - y), wide = 0.72 * (1 - t * 0.35) + 0.07 * Math.sin(i * 0.9);
    for (let k = 0; k <= across; k++) { const s = (k / across) * 2 - 1, px = x - ((v - y) / l) * s * wide, py = y + ((u - x) / l) * s * wide; pp.push(px, py, (ground.at(px, py)?.z ?? 0) + (Math.abs(s) > 0.99 ? -0.02 : 0.03)); }
  }
  for (let i = 0; i < long; i++) for (let k = 0; k < across; k++) { const a = i * (across + 1) + k; pi.push(a + across + 1, a + 1, a, a + across + 1, a + across + 2, a + 1); }
  // Its faces look up.
  const path: SceneObject = { id: freshId([...doc.objects, hill]), name: freshName(doc.objects, 'Path'), kind: 'mesh', at: [at[0], at[1], 0], turn: [0, 0, 0], scale: [1, 1, 1], smooth: true, material: { colour: '#b98d62', metal: 0, rough: 0.95 }, mesh: mended({ positions: pp, indices: upwards(pp, pi) }) };
  return { hill, path };
}
function upwards(p: readonly number[], tris: number[]): number[] {
  const [a, b, c] = [tris[0]! * 3, tris[1]! * 3, tris[2]! * 3], z = (p[b]! - p[a]!) * (p[c + 1]! - p[a + 1]!) - (p[b + 1]! - p[a + 1]!) * (p[c]! - p[a]!);
  if (z >= 0) return tris;
  const out: number[] = [];
  for (let t = 0; t < tris.length; t += 3) out.push(tris[t]!, tris[t + 2]!, tris[t + 1]!);
  return out;
}
/** A whole place: a hill, a path up it, and everything that grows there. */
export function newForest(doc: SceneDoc, at: [number, number] = [0, 0]): { objects: SceneObject[]; places: Place[] } {
  const { hill, path } = newHill(doc, at), objects = [hill, path], places: Place[] = [];
  for (const what of ['pines', 'rocks', 'flowers', 'grass'] as const) { const g = newGrown({ ...doc, objects: [...doc.objects, ...objects] }, what, hill, path); objects.push(...g.objects); places.push(g.place); }
  return { objects, places };
}

// ---- The ground's look, the time of day and the mist. ----
export type GroundLook = 'meadow' | 'rock' | 'sand' | 'snow';
export const GROUNDS: Record<GroundLook, { colour: string; metal: number; rough: number }> = {
  meadow: { colour: '#6f9440', metal: 0, rough: 0.95 }, rock: { colour: '#85827c', metal: 0, rough: 0.9 }, sand: { colour: '#d9b577', metal: 0, rough: 0.95 }, snow: { colour: '#eef3f8', metal: 0, rough: 0.7 },
};
export type Time = 'morning' | 'noon' | 'evening' | 'night';
export const TIMES: Record<Time, { label: string; sun: { turn: Vec3; power: number; colour: string }; world: SceneDoc['world'] }> = {
  morning: { label: 'Morning', sun: { turn: [66, 0, 62], power: 4.5, colour: '#ffe2bd' }, world: { colour: '#b9d3e6', strength: 1.2, sky: 'day' } },
  noon: { label: 'Noon', sun: { turn: [28, 0, 20], power: 3.6, colour: '#fffaf0' }, world: { colour: '#a8cdf0', strength: 1, sky: 'day' } },
  evening: { label: 'Evening', sun: { turn: [66, 0, -58], power: 6, colour: '#ffc58a' }, world: { colour: '#a9bccf', strength: 1.8, sky: 'day' } },
  night: { label: 'Night', sun: { turn: [48, 0, -35], power: 0.35, colour: '#a9c2ff' }, world: { colour: '#0e1730', strength: 0.6 } },
};
const isSun = (o: SceneObject) => o.kind === 'light' && o.light?.type === 'sun';
/** The time of day a scene's light is set to, if it is one of these. */
export function timeOf(doc: SceneDoc): Time | null {
  const sun = doc.objects.find((o) => isSun(o) && !o.hidden);
  return (Object.keys(TIMES) as Time[]).find((k) => { const t = TIMES[k]; return !!sun && sun.light!.colour === t.sun.colour && sun.light!.power === t.sun.power && sun.turn.every((v, i) => Math.abs(v - t.sun.turn[i]!) < 0.01) && doc.world.colour === t.world.colour && doc.world.sky === t.world.sky; }) ?? null;
}
/** Sets the scene's sun and sky to a time of day, making a sun where there is none. */
export function setTime(doc: SceneDoc, time: Time): void {
  const t = TIMES[time], mist = doc.world.mist;
  doc.world = { ...t.world, ...(mist ? { mist } : {}) };
  let sun = doc.objects.find((o) => isSun(o) && !o.hidden);
  if (!sun) { sun = { id: freshId(doc.objects), name: freshName(doc.objects, 'Sun'), kind: 'light', at: [4, -4, 8], turn: [0, 0, 0], scale: [1, 1, 1], light: { type: 'sun', power: 3, colour: '#ffffff' } }; doc.objects.push(sun); }
  sun.turn = [...t.sun.turn];
  sun.light = { ...sun.light!, power: t.sun.power, colour: t.sun.colour };
  delete sun.keys;
}
/** How much of what is seen the mist hides, for each metre. */
export const mistOf = (world: SceneDoc['world']): number => (world.mist ?? 0) ** 2 * 0.03;
export const mistWords = (m: number): string => (m <= 0 ? 'None' : m < 0.45 ? 'Light' : m < 0.75 ? 'Some' : 'Thick');

/** What Mobius is asked when the person says what a place should be, or what to change in one made by rule. */
export function placePrompt(words: string, doc: SceneDoc, world: World | null = null): string {
  const others = `Its objects: ${doc.objects.filter((o) => !o.group).map((o) => `${o.name} (${KIND_NAMES[o.kind].toLowerCase()}, id ${o.id})`).join(', ') || 'none yet'}.`;
  if (world) return [
    `About the place “${world.name}” in the scene: "${words.trim()}".`, 'It is made by rule: change its entry in "places" in the scene\'s file (skills.read app:scene says how), its land, water, paths, what grows and the look, and the sun and sky for the light. Never write out trees or ground.',
    'Leave what is in its "hand" as it is: that is what the person changed. Something new that stands on the land goes in its "yours". Keep "chance" unless they want another one.', others, 'Then look at it with scene.look, through the camera and from around, and fix what does not look right.',
  ].join('\n');
  return [
    `Make this place in the scene: "${words.trim()}".`, others,
    'What grows or lies about in numbers goes in "places" in the scene\'s file (skills.read app:scene says how): the pattern once, as a group, and how many of it, never the copies. Keep what is there unless the words ask for something else. Then look at it with scene.look, through the camera and from around, and fix what does not look right.',
  ].join('\n');
}
