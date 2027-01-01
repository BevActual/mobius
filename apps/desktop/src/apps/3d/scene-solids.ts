/**
 * Joining shapes and cutting them out of each other (scene-format.ts, the combine modifier). The solid geometry is
 * worked out in Rust, by the kernel CAD uses (crates/mobius-workspace/src/solids.rs), so an answer takes a moment:
 * until it comes a shape is drawn as it was, and everyone listening (`onSolids`) is told when there is a new one.
 */
import { isNotesFailure } from '@mobius/shared';
import { comesLater, matrixOf, type SceneDoc, type SceneObject, type SolidOp, type SolidPart, type Vec3 } from './scene-format';
import { weld, type MeshData } from './scene-edit';
import { modifiedMesh } from './scene-modifiers';
import { turnMatrix, turnOf } from './scene-turn';
import { madeWorld } from './scene-worlds';

type Combine = Extract<NonNullable<SceneObject['modifiers']>[number], { type: 'combine' }>;
export type SolidMaker = (op: SolidOp, meshes: { positions: number[]; indices: number[] }[]) => Promise<{ positions: number[]; indices: number[] } | { problem: string }>;

const withRust: SolidMaker = async (op, meshes) => {
  const got = await window.mobius.scene?.combine?.(op, meshes);
  return !got ? { problem: 'Shapes cannot be joined or cut here.' } : isNotesFailure(got) ? { problem: got.message } : got;
};
let maker: SolidMaker = withRust;
/** Another way to work solids out, for tests. */
export function setSolidMaker(to: SolidMaker | null) { maker = to ?? withRust; made.clear(); }

const KEEP = 200;
export type Asked = MeshData | { problem: string };
const made = new Map<string, Asked | Promise<void>>();
const listeners = new Set<() => void>();
let version = 0;
let waiting = 0;
/** How many answers have come: a shape kept from before is out of date once this has moved on. */
export const solidsVersion = () => version;
export function onSolids(listener: () => void): () => void { listeners.add(listener); return () => { listeners.delete(listener); }; }

/** Runs `work` and says whether a join or a cut in it is still being worked out. */
export function whileMaking<T>(work: () => T): { made: T; waiting: boolean } {
  const before = waiting;
  const out = work();
  const still = waiting > before;
  waiting = before;
  return { made: out, waiting: still };
}

/** FNV-1a over every number, two ways, so two meshes are told apart. */
function sumOf(meshes: readonly MeshData[]): string {
  let a = 0x811c9dc5, b = 0x9e3779b9;
  for (const m of meshes) for (const list of [m.positions, m.indices]) for (const v of list) {
    const n = Math.round(v * 1e6) | 0;
    a = Math.imul(a ^ n, 0x01000193); b = Math.imul(b ^ n, 0x85ebca6b) ^ (b >>> 13);
  }
  return `${meshes.map((m) => `${m.positions.length}.${m.indices.length}`).join('-')}:${(a >>> 0).toString(36)}${(b >>> 0).toString(36)}`;
}
const insideOut = (scale: Vec3) => scale[0] * scale[1] * scale[2] < 0;
const turned = (indices: readonly number[]) => { const out = [...indices]; for (let t = 0; t + 2 < out.length; t += 3) [out[t + 1], out[t + 2]] = [out[t + 2]!, out[t + 1]!]; return out; };

const placed = (p: SolidPart, positions: readonly number[]): number[] => {
  const m = matrixOf(p), out: number[] = [];
  for (let i = 0; i < positions.length; i += 3) for (let k = 0; k < 3; k++) out.push(m[k]! * positions[i]! + m[4 + k]! * positions[i + 1]! + m[8 + k]! * positions[i + 2]! + m[12 + k]!);
  return out;
};

/** The shapes a combine works on, in metres round the object's middle: its own first, then its parts. */
function shapesOf(m: MeshData, mod: Combine): MeshData[] {
  const own = weld(m.positions.map((v, i) => v * mod.from[i % 3]!), m.indices);
  return [own, ...mod.with.flatMap((p) => {
    const g = modifiedMesh({ ...p, id: '' });
    if (!g?.indices.length) return [];
    return [weld(placed(p, g.positions), insideOut(p.scale) ? turned(g.indices) : g.indices)];
  })];
}

/** What was worked out for `key`, or null while it is: the first time, `work` is asked for it. */
export function fromRust(key: string, work: () => Promise<Asked>): Asked | null {
  const had = made.get(key);
  if (had && !(had instanceof Promise)) return had;
  waiting += 1;
  if (!had) {
    if (made.size > KEEP) for (const [k, v] of made) if (!(v instanceof Promise)) { made.delete(k); break; }
    const asked: Promise<void> = work().catch((e: unknown) => ({ problem: e instanceof Error ? e.message : 'The shape could not be worked out.' })).then((got) => {
      if (made.get(key) !== asked) return;
      made.set(key, got);
      version += 1;
      for (const l of [...listeners]) l();
    });
    made.set(key, asked);
  }
  return null;
}

/** The mesh with the parts joined to it or cut out of it; as it was while that is worked out, or when it cannot be. */
export function combine(m: MeshData, mod: Combine): MeshData {
  const shapes = shapesOf(m, mod);
  const had = fromRust(`${mod.op}:${sumOf(shapes)}`, () => maker(mod.op, shapes));
  return !had || 'problem' in had ? m : { ...had, positions: had.positions.map((v, i) => v / mod.from[i % 3]!) };
}

/** Why the object's joins and cuts cannot be done, if one cannot. */
export function solidProblem(o: SceneObject): string | null {
  let found: string | null = null;
  const look = (x: SceneObject, deep: number) => (x.modifiers ?? []).forEach((mod, i) => {
    if (mod.type !== 'combine' || mod.on === false || found) return;
    const before = modifiedMesh(x, x.modifiers!.slice(0, i).filter((y) => y.on !== false));
    const got = before && made.get(`${mod.op}:${sumOf(shapesOf(before, mod))}`);
    if (got && 'problem' in got) found = got.problem;
    else if (deep < 6) mod.with.forEach((p) => look({ ...p, id: '' }, deep + 1));
  });
  look(o, 0);
  return found;
}

/** Waits until every join and cut in the scene is worked out, for a picture, a film or a file of it. */
export async function solidsReady(doc: SceneDoc): Promise<void> {
  if (doc.characters?.length) await (await import('./scene-moves')).movesReady().catch(() => undefined);
  const solid = doc.objects.filter(comesLater);
  // One inside another is asked for once the inner one is there, so this goes round.
  for (let round = 0; round < 50; round++) {
    if (!whileMaking(() => { solid.forEach((o) => modifiedMesh(o)); for (const w of doc.worlds ?? []) madeWorld(w, doc.objects); }).waiting) return;
    await Promise.all([...made.values()].filter((v): v is Promise<void> => v instanceof Promise));
  }
}

const vec = (f: (k: number) => number): Vec3 => [f(0) + 0, f(1) + 0, f(2) + 0];
/** A turn as three angles, with no -0. */
const anglesOf = (m: Parameters<typeof turnOf>[0]) => { const t = turnOf(m); return vec((k) => t[k]!); };
const grid3 = (f: (row: number, col: number) => number) => [0, 1, 2].flatMap((i) => [0, 1, 2].map((j) => f(i, j))) as Parameters<typeof turnOf>[0];
/** Which of the object's own axes run backwards (a scale below nothing mirrors it, and its parts with it). */
const signs = (scale: Vec3): Vec3 => vec((k) => (scale[k]! < 0 ? -1 : 1));

/** `other` as a part of `body`: its place and turn as `body` sees them. */
export function partOf(body: SceneObject, other: SceneObject): SolidPart {
  const { id: _id, group: _group, keys: _keys, hidden: _hidden, falls: _falls, ...rest } = structuredClone(other);
  const r = turnMatrix(body.turn), q = turnMatrix(other.turn), s = signs(body.scale), d = vec((k) => other.at[k]! - body.at[k]!);
  const own = (i: number, v: (k: number) => number) => r[i]! * v(0) + r[3 + i]! * v(1) + r[6 + i]! * v(2);
  return {
    ...rest, at: vec((i) => s[i]! * own(i, (k) => d[k]!)), scale: vec((k) => s[k]! * other.scale[k]!),
    turn: anglesOf(grid3((i, j) => s[i]! * s[j]! * own(i, (k) => q[k * 3 + j]!))),
  };
}

/** A part as an object of the scene again, where it is now: scaled since it went in, it comes out as large as it looks. */
export function partOut(body: SceneObject, part: SolidPart, from: Vec3): Omit<SceneObject, 'id'> {
  const r = turnMatrix(body.turn), q = turnMatrix(part.turn), s = signs(body.scale), grown = vec((k) => Math.abs(body.scale[k]!) / from[k]!);
  const world = (i: number, v: (k: number) => number) => r[i * 3]! * v(0) + r[i * 3 + 1]! * v(1) + r[i * 3 + 2]! * v(2);
  return {
    ...structuredClone(part), at: vec((i) => body.at[i]! + world(i, (k) => s[k]! * grown[k]! * part.at[k]!)),
    scale: vec((j) => s[j]! * part.scale[j]! * Math.hypot(...[0, 1, 2].map((k) => q[k * 3 + j]! * grown[k]!))),
    turn: anglesOf(grid3((i, j) => world(i, (k) => s[k]! * s[j]! * q[k * 3 + j]!))),
  };
}
