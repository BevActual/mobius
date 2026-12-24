/**
 * Cloth and ropes in 3D. An object says what stuff it is and how it is held (`hangs`); here its shape is made fine enough
 * to fold, and what holds it is found. How it moves is worked out in the shell with what falls (scene-falls.ts asks,
 * crates/mobius-workspace/src/cloth.rs works it out).
 */
import { posed, withoutFall, hungAt, type Animation, type ClothMade, type Hang, type Hung, type Run } from './scene-anim';
import { type SceneDoc, type SceneObject, type Vec3 } from './scene-format';
import { along, isClosed } from './scene-line';
import { modifiedMesh } from './scene-modifiers';
import { even } from './scene-reshape';
import { densify } from './scene-sculpt';
import { turnMatrix } from './scene-turn';

/** What a cloth can be made of: how heavy a square metre is, how far it gives, how stiffly it folds, how thick it is and how well it holds on. */
export const CLOTHS: Record<ClothMade, { label: string; kg: number; stretch: number; bend: number; thick: number; grip: number }> = {
  silk: { label: 'Silk', kg: 0.07, stretch: 0.002, bend: 0.02, thick: 0.004, grip: 0.2 }, cotton: { label: 'Cotton', kg: 0.2, stretch: 0, bend: 0.004, thick: 0.005, grip: 0.5 },
  wool: { label: 'Wool', kg: 0.45, stretch: 0.03, bend: 0.0015, thick: 0.01, grip: 0.8 }, leather: { label: 'Leather', kg: 0.9, stretch: 0, bend: 0.0002, thick: 0.008, grip: 0.7 },
  rubber: { label: 'Rubber', kg: 0.6, stretch: 0.25, bend: 0.001, thick: 0.005, grip: 1 },
};
export const CLOTH_NAMES = Object.keys(CLOTHS) as ClothMade[];
/** About how many corners a cloth is made of: enough to fold, few enough to work out in a few seconds. */
export const CLOTH_CORNERS = 2400;
const ROPE_CORNERS = 90;
/** How near something must be at the start to hold a cloth that is held where it touches, in metres. */
const TOUCH = 0.03;
export const MAX_WIND = 30;
export const MAX_PUFF = 3;

export const isRope = (o: Pick<SceneObject, 'kind' | 'line'>): boolean => o.kind === 'line' && o.line?.form === 'pipe';
/** The objects that hang: shapes that say so and are not part of a character. */
export function hangers(doc: SceneDoc): SceneObject[] {
  const bones = new Set((doc.characters ?? []).map((c) => c.name));
  return doc.objects.filter((o) => o.hangs && !o.place && !o.hidden && !o.person && o.kind !== 'light' && o.kind !== 'camera' && !(o.group && bones.has(o.group)));
}

/** How a thing starts out as cloth: a rope by one end, what stands upright by its top edge, what lies level by nothing. */
export function startsHanging(o: SceneObject): Hang {
  if (isRope(o)) return { made: 'cotton', held: 'edge' };
  const p = standing(o, sheetOf(o).positions), size = [0, 1, 2].map((k) => { let lo = Infinity, hi = -Infinity; for (let i = k; i < p.length; i += 3) { lo = Math.min(lo, p[i]!); hi = Math.max(hi, p[i]!); } return hi - lo; });
  if (sheetOf(o).closed) return { made: 'cotton', puff: 1 };
  return size[2]! > Math.max(size[0]!, size[1]!) * 0.4 ? { made: 'cotton', held: 'edge' } : { made: 'cotton' };
}
export interface ClothAsk { positions: number[]; indices?: number[]; kg: number; stretch: number; bend: number; thick: number; grip: number; wind?: Vec3; puff?: number; touching?: number; held?: { corner: number; path: number[] }[] }
/** A cloth's shape in metres before it is put in its place: fine, even triangles. */
interface Sheet { positions: number[]; indices: number[]; uvs?: number[]; thick?: number[]; closed: boolean; /** About how far apart its corners are, in metres. */ fine?: number }

const sheets = new Map<string, Sheet>();
/** The shape of a thing as cloth, worked out once for as long as it is made the same way. */
export function sheetOf(o: SceneObject): Sheet {
  const key = JSON.stringify([o.kind, o.scale, o.modifiers, o.line, o.letters, o.mesh?.positions, o.mesh?.indices]), had = sheets.get(key);
  if (had) return had;
  const made = isRope(o) ? ropeOf(o) : clothOf(o);
  if (sheets.size >= 12) sheets.delete(sheets.keys().next().value!);
  // A shape still being worked out is asked for again.
  if (made.positions.length) sheets.set(key, made);
  return made;
}
function clothOf(o: SceneObject): Sheet {
  const s = o.scale.map((v) => Math.abs(v) || 1e-6) as Vec3, plain = !o.modifiers?.some((m) => m.on !== false);
  if (plain && o.kind === 'plane') {
    const fine = Math.sqrt((4 * s[0] * s[1]) / CLOTH_CORNERS), [n, m] = [s[0], s[1]].map((h) => Math.min(400, Math.max(2, Math.round((2 * h) / fine)))) as [number, number];
    const positions: number[] = [], uvs: number[] = [], indices: number[] = [];
    for (let j = 0; j <= m; j++) for (let i = 0; i <= n; i++) { positions.push(((2 * i) / n - 1) * s[0], ((2 * j) / m - 1) * s[1], 0); uvs.push(i / n, 1 - j / m); }
    // Every other square is cut the other way, so that it folds alike to both sides.
    for (let j = 0; j < m; j++) for (let i = 0; i < n; i++) { const a = j * (n + 1) + i, b = a + 1, c = a + n + 1, d = c + 1; if ((i + j) % 2) indices.push(a, b, c, b, d, c); else indices.push(a, b, d, a, d, c); }
    return { positions, indices, uvs, closed: false, fine };
  }
  const uvs = plain && o.mesh?.uvs, own = uvs ? { positions: o.mesh!.positions, indices: o.mesh!.indices, uvs } : modifiedMesh(o);
  if (!own?.indices.length) return { positions: [], indices: [], closed: false };
  const m = { ...own, positions: own.positions.map((v, k) => v * o.scale[k % 3]!) };
  const fine = Math.sqrt((areaOf(m) / CLOTH_CORNERS) * 1.15);
  // A mesh with a picture on it keeps its triangles, cut smaller; any other is laid out afresh, evenly.
  const g = uvs ? densify(m, CLOTH_CORNERS / 2) : even(m, fine), edges = new Map<number, number>(), n = g.positions.length / 3;
  for (let t = 0; t < g.indices.length; t += 3) for (let k = 0; k < 3; k++) { const a = g.indices[t + k]!, b = g.indices[t + ((k + 1) % 3)]!, e = Math.min(a, b) * n + Math.max(a, b); edges.set(e, (edges.get(e) ?? 0) + 1); }
  return { positions: [...g.positions], indices: [...g.indices], ...('uvs' in g && g.uvs ? { uvs: g.uvs as number[] } : {}), closed: edges.size > 0 && [...edges.values()].every((x) => x === 2), fine };
}
const areaOf = (m: { positions: readonly number[]; indices: readonly number[] }) => {
  let sum = 0;
  for (let t = 0; t < m.indices.length; t += 3) {
    const [a, b, c] = [0, 1, 2].map((k) => m.positions.slice(m.indices[t + k]! * 3, m.indices[t + k]! * 3 + 3)) as [number[], number[], number[]], u = b.map((v, k) => v - a[k]!), w = c.map((v, k) => v - a[k]!);
    sum += Math.hypot(u[1]! * w[2]! - u[2]! * w[1]!, u[2]! * w[0]! - u[0]! * w[2]!, u[0]! * w[1]! - u[1]! * w[0]!) / 2;
  }
  return Math.max(sum, 1e-9);
};
/** A rope's middle line in even steps. */
function ropeOf(o: SceneObject): Sheet {
  const spots = along(o.line!, 2).map((s) => ({ p: s.p.map((v, k) => v * o.scale[k]!) as Vec3, wide: s.wide }));
  if (isClosed(o.line!) && spots.length) spots.push(spots[0]!);
  const at = [0]; for (let i = 1; i < spots.length; i++) at.push(at[i - 1]! + Math.hypot(...spots[i]!.p.map((v, k) => v - spots[i - 1]!.p[k]!)));
  const long = at.at(-1) ?? 0, steps = Math.max(1, Math.min(ROPE_CORNERS, Math.round(long / Math.max(0.01, o.line!.thick * 0.75)))), positions: number[] = [], thick: number[] = [];
  if (long > 0) for (let i = 0, k = 0; i <= steps; i++) {
    const d = (long * i) / steps;
    while (k < spots.length - 2 && at[k + 1]! < d) k++;
    const t = Math.min(1, (d - at[k]!) / (at[k + 1]! - at[k]! || 1)), a = spots[k]!, b = spots[k + 1]!;
    positions.push(...a.p.map((v, c) => v + (b.p[c]! - v) * t)); thick.push(a.wide + (b.wide - a.wide) * t);
  }
  return { positions, indices: [], thick, closed: false };
}

/** Each corner in the scene, as the object stands. */
function standing(o: Pick<SceneObject, 'at' | 'turn'>, p: readonly number[]): number[] {
  const m = turnMatrix(o.turn), out = new Array<number>(p.length);
  for (let i = 0; i < p.length; i += 3) for (let k = 0; k < 3; k++) out[i + k] = o.at[k]! + m[k * 3]! * p[i]! + m[k * 3 + 1]! * p[i + 1]! + m[k * 3 + 2]! * p[i + 2]!;
  return out;
}
/** The corners that hold it, by where they are at the start. */
export function heldCorners(o: SceneObject, p: readonly number[], rope: boolean): number[] {
  const n = p.length / 3, held = o.hangs?.held;
  if (!n || !held || held === 'touching') return [];
  if (rope) return held === 'corners' ? [0, n - 1] : [p[2]! >= p[(n - 1) * 3 + 2]! - 1e-6 ? 0 : n - 1];
  const all = Array.from({ length: n }, (_, i) => i), m = turnMatrix(o.turn), span = (d: Vec3): [number, number] => { let lo = Infinity, hi = -Infinity; for (const i of all) { const v = along3(p, i, d); lo = Math.min(lo, v); hi = Math.max(hi, v); } return [lo, hi]; };
  const axes = [0, 1, 2].map((k) => [m[k]!, m[k + 3]!, m[k + 6]!] as Vec3), sizes = axes.map((d) => { const [a, b] = span(d); return b - a; }), long = Math.max(...sizes);
  const [low, high] = span([0, 0, 1]);
  // Lying flat, it has no top: its corners are all four, its edge the one at its back.
  const flat = high - low < long * 0.05, up: Vec3 = flat ? axes[1]! : [0, 0, 1], [, top] = span(up), tall = flat ? sizes[1]! : high - low;
  if (held === 'corners' && flat) return [...new Set([[1, 1], [1, -1], [-1, 1], [-1, -1]].map(([a, b]) => most(all, (i) => along3(p, i, axes[0]!) * a! / (sizes[0] || 1) + along3(p, i, axes[1]!) * b! / (sizes[1] || 1))))];
  const near = all.filter((i) => along3(p, i, up) > top - Math.max(tall * 0.015, 1e-5));
  if (held === 'edge') return near;
  // The two ends of its top.
  const side = axes.map((d, k) => ({ d, size: sizes[k]! - Math.abs(d[0] * up[0] + d[1] * up[1] + d[2] * up[2]) * 1e6 })).sort((a, b) => b.size - a.size)[0]!.d, upper = all.filter((i) => along3(p, i, up) > top - tall * 0.2);
  return [...new Set([1, -1].map((s) => most(upper, (i) => along3(p, i, side) * s + (along3(p, i, up) - top) * 2)))];
}
const along3 = (p: readonly number[], i: number, d: Vec3) => p[i * 3]! * d[0] + p[i * 3 + 1]! * d[1] + p[i * 3 + 2]! * d[2];
const most = (list: readonly number[], of: (i: number) => number) => list.reduce((b, i) => (of(i) > of(b) + 1e-9 ? i : b), list[0]!);

const five = (v: number) => Math.round(v * 1e5) / 1e5;
/** The cloth as the shell is asked about it. What holds it goes by the object's own keys. */
export function clothAsk(o: SceneObject, anim: Animation): ClothAsk {
  const h: Hang = o.hangs!, sheet = sheetOf(o), rope = isRope(o), first = posed(o, anim.start), positions = standing(first, sheet.positions).map(five), stuff = CLOTHS[h.made];
  const corners = heldCorners(first, positions, rope), moves = (o.keys?.length ?? 0) > 1, at = corners.map((corner) => ({ corner, own: sheet.positions.slice(corner * 3, corner * 3 + 3), path: [] as number[] }));
  if (moves) for (let f = anim.start; f <= anim.end; f++) { const stands = posed(o, f); for (const c of at) c.path.push(...standing(stands, c.own).map(five)); }
  else for (const c of at) c.path = positions.slice(c.corner * 3, c.corner * 3 + 3);
  const wide = Math.max(0.002, o.line?.thick ?? 0) / 2;
  return {
    positions, ...(rope ? {} : { indices: sheet.indices }),
    // A rope weighs what hemp of its thickness does.
    ...(rope ? { kg: Math.max(0.001, Math.PI * wide * wide * 900), stretch: 0.005, bend: 0.002, thick: wide, grip: 0.6 } : { kg: stuff.kg, stretch: stuff.stretch, bend: stuff.bend, // Kept a little further off where its corners are far apart, so that an edge under it does not come through between them.
      thick: Math.max(stuff.thick, Math.min(0.05, (sheet.fine ?? 0) * 0.2)), grip: stuff.grip }),
    ...(h.wind ? { wind: h.wind } : {}), ...(h.puff && sheet.closed ? { puff: h.puff } : {}), ...(h.held === 'touching' ? { touching: TOUCH + (rope ? wide : 0) } : {}),
    ...(at.length ? { held: at.map(({ corner, path }) => ({ corner, path })) } : {}),
  };
}
/** What the shell worked out, as the scene keeps it. */
export function clothRun(o: SceneObject, path: number[], _anim: Animation): Hung {
  const s = sheetOf(o);
  return { path: Float32Array.from(path), corners: s.positions.length / 3, indices: s.indices, ...(s.uvs ? { uvs: s.uvs } : {}), ...(s.thick ? { thick: s.thick } : {}), closed: s.closed, ...(s.indices.length ? { rest: Float32Array.from(s.positions) } : {}) };
}
/** The objects as they hang at `frame`, kept: shapes of their own from then on, that no longer move. */
export function keptHanging(doc: SceneDoc, run: Run | undefined, frame: number, only?: ReadonlySet<string>): SceneDoc {
  if (!run?.cloths?.size) return doc;
  return { ...doc, objects: doc.objects.map((o) => {
    const hung = o.hangs && (!only || only.has(o.id)) ? hungAt(o, run, frame, true) : null;
    if (!hung) return o;
    const { keys: _keys, ...rest } = withoutFall(hung);
    if (rest.mesh) { const { rest: _was, ...mesh } = rest.mesh; rest.mesh = { ...mesh, positions: mesh.positions.map(five) }; }
    if (rest.line) rest.line = { ...rest.line, points: rest.line.points.map((p) => ({ ...p, at: p.at.map(five) as Vec3 })) };
    return rest as SceneObject;
  }) };
}
