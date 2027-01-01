/**
 * What falls, rolls and bounces in 3D. An object says what it is made of (`falls`), and Rapier works out where it goes in
 * the shell (crates/mobius-workspace/src/falls.rs) from where it stands at the scene's first frame. Nothing of it is
 * written down: the same scene falls the same way every time, until it is kept as keys.
 */
import { DEFAULT_ANIMATION, poseAt, posedScene, withoutFall, type Animation, type Fall, type Key, type Made, type Run } from './scene-anim';
import { clothAsk, clothRun, hangers, type ClothAsk } from './scene-cloth';
import { BONE_NAMES, BONE_PAIRS, characterAt, type Character } from './scene-character';
import type { Geometry, SceneDoc, SceneObject, Vec3 } from './scene-format';
import { shapeOf } from './scene-modifiers';
import { patterns } from './scene-places';
import { solidsReady } from './scene-solids';
import { turnMatrix, turnOf } from './scene-turn';
import { thinKeys } from './scene-gltf';

/** What a thing can be made of: how heavy a cubic metre is, how much it bounces, how well it holds on. */
export const MADE_OF: Record<Made, { label: string; dense: number; bounce: number; grip: number }> = {
  steel: { label: 'Steel', dense: 7850, bounce: 0.3, grip: 0.6 }, wood: { label: 'Wood', dense: 650, bounce: 0.35, grip: 0.5 },
  rubber: { label: 'Rubber', dense: 1100, bounce: 0.8, grip: 0.9 }, stone: { label: 'Stone', dense: 2600, bounce: 0.15, grip: 0.65 },
};
export const MADES = Object.keys(MADE_OF) as Made[];
/** The least and most a thing can weigh here, in kg, and how hard it can be pushed, in metres a second. */
export const WEIGHTS: readonly [number, number] = [0.001, 100_000];
export const MAX_PUSH = 100;

const solid = (o: SceneObject) => !o.hidden && o.kind !== 'light' && o.kind !== 'camera';
const bony = (doc: SceneDoc) => new Set((doc.characters ?? []).map((c) => c.name));
/** The objects that fall: shapes that say so and are not part of a character. */
export function fallers(doc: SceneDoc): SceneObject[] {
  const bones = bony(doc);
  return doc.objects.filter((o) => o.falls && !o.hangs && !o.place && solid(o) && !(o.group && bones.has(o.group)));
}

/** What needs working out before the scene can play: what falls, and what hangs. */
export const loose = (doc: SceneDoc): SceneObject[] => [...fallers(doc), ...hangers(doc)];

/** An object's volume in cubic metres, from its triangles; an open shape's is that of a thin sheet. */
export function volumeOf(o: SceneObject, g: Geometry | null = shapeOf(o)): number {
  if (!g) return 0.001;
  const p = g.positions, s = o.scale;
  let v = 0, area = 0;
  for (let t = 0; t + 2 < g.indices.length; t += 3) {
    const [a, b, c] = [0, 1, 2].map((k) => { const i = g.indices[t + k]! * 3; return [p[i]! * s[0], p[i + 1]! * s[1], p[i + 2]! * s[2]] as Vec3; }) as [Vec3, Vec3, Vec3];
    const x = (b[1] - a[1]) * (c[2] - a[2]) - (b[2] - a[2]) * (c[1] - a[1]), y = (b[2] - a[2]) * (c[0] - a[0]) - (b[0] - a[0]) * (c[2] - a[2]), z = (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0]);
    v += (a[0] * x + a[1] * y + a[2] * z) / 6;
    area += Math.hypot(x, y, z) / 2;
  }
  return Math.max(Math.abs(v), area * 0.0005, 1e-7);
}
/** Two figures are enough for a weight: 45 kg, 1,200 kg, 0.35 kg. */
export const plainKg = (kg: number): number => (kg >= 100 ? Math.round(kg / 10) * 10 : Number(kg.toPrecision(2)));
/** What a falling object weighs, bounces and holds: what was set, or what its stuff and its size come to. */
export function stuffOf(o: SceneObject): { made: Made; kg: number; bounce: number; grip: number; push: Vec3 } {
  const f: Fall = o.falls ?? { made: 'wood' }, m = MADE_OF[f.made];
  return { made: f.made, kg: f.kg ?? Math.min(WEIGHTS[1], Math.max(WEIGHTS[0], plainKg(volumeOf(o) * m.dense))), bounce: f.bounce ?? m.bounce, grip: f.grip ?? m.grip, push: f.push ?? [0, 0, 0] };
}

// ---- Asking the shell. ----
type Shape = { kind: 'ball'; r: number } | { kind: 'box'; half: Vec3 } | { kind: 'cylinder' | 'capsule'; r: number; half: number } | { kind: 'mesh'; positions: number[]; indices: number[] };
interface Thing { as: 'falls' | 'stays' | 'moves'; shape: Shape; pose: number[]; path?: number[]; kg?: number; bounce?: number; grip?: number; push?: Vec3 }
export interface FallAsk { fps: number; frames: number; floor: number; things: Thing[]; cloths?: ClothAsk[] }
type Faller = (ask: FallAsk) => Promise<{ paths: number[][]; cloths?: number[][] } | { problem: string }>;
const byShell: Faller = async (ask) => {
  const got = await window.mobius?.scene?.fall?.(ask);
  if (!got) return { problem: 'Falling needs the Mobius app.' };
  return 'paths' in got ? got : { problem: got.message || 'How it falls could not be worked out.' };
};
let faller: Faller = byShell;
/** Another way to work it out, for tests; null goes back to the shell. */
export function setFaller(f: Faller | null) { faller = f ?? byShell; runs.clear(); version += 1; }

type M3 = ReturnType<typeof turnMatrix>;
/** A turn matrix as a quaternion, x y z w. */
export function quaternionOf(m: M3): [number, number, number, number] {
  const [a, b, c, d, e, f, g, h, i] = m, t = a + e + i;
  if (t > 0) { const s = Math.sqrt(t + 1) * 2; return [(h - f) / s, (c - g) / s, (d - b) / s, s / 4]; }
  if (a > e && a > i) { const s = Math.sqrt(1 + a - e - i) * 2; return [s / 4, (b + d) / s, (c + g) / s, (h - f) / s]; }
  if (e > i) { const s = Math.sqrt(1 + e - a - i) * 2; return [(b + d) / s, s / 4, (f + h) / s, (c - g) / s]; }
  const s = Math.sqrt(1 + i - a - e) * 2;
  return [(c + g) / s, (f + h) / s, s / 4, (d - b) / s];
}
export function matrixOfQuaternion([x, y, z, w]: readonly [number, number, number, number]): M3 {
  return [1 - 2 * (y * y + z * z), 2 * (x * y - z * w), 2 * (x * z + y * w), 2 * (x * y + z * w), 1 - 2 * (x * x + z * z), 2 * (y * z - x * w), 2 * (x * z - y * w), 2 * (y * z + x * w), 1 - 2 * (x * x + y * y)];
}
const seven = (at: Vec3, turn: M3): number[] => [...at, ...quaternionOf(turn)];
/** The same turn said the way nearest to `was`: three angles that run on rather than jump from 180 to -180. */
export function nearTurn(turn: Vec3, was: Vec3): Vec3 {
  const on = (v: Vec3): Vec3 => v.map((x, k) => x + 360 * Math.round((was[k]! - x) / 360)) as Vec3;
  const a = on(turn), b = on([turn[0] + 180, 180 - turn[1], turn[2] + 180]), far = (v: Vec3) => v.reduce((s, x, k) => s + Math.abs(x - was[k]!), 0);
  return far(a) <= far(b) ? a : b;
}

/** An object's shape for falling, in metres round its own middle, and how far that is moved from it (a sheet lies under its face). */
function shapeFor(o: SceneObject): { shape: Shape; down: number } | null {
  const g = shapeOf(o);
  if (!g?.indices.length) return null;
  const s = o.scale.map(Math.abs) as Vec3, plain = !o.modifiers?.some((m) => m.on !== false);
  if (plain && o.kind === 'cube') return { shape: { kind: 'box', half: s }, down: 0 };
  if (plain && o.kind === 'plane') return o.falls ? { shape: { kind: 'box', half: [s[0], s[1], 0.004] }, down: 0 } : { shape: { kind: 'box', half: [s[0], s[1], 0.02] }, down: 0.02 };
  const even = Math.abs(s[0] - s[1]) < 1e-3 * s[0];
  if (plain && o.kind === 'sphere' && even && Math.abs(s[0] - s[2]) < 1e-3 * s[0]) return { shape: { kind: 'ball', r: s[0] }, down: 0 };
  if (plain && o.kind === 'cylinder' && even) return { shape: { kind: 'cylinder', r: s[0], half: s[2] }, down: 0 };
  // Corners in the same place made one: a drawn shape has them apart, for its sharp edges.
  const seen = new Map<string, number>(), positions: number[] = [], at: number[] = [], indices: number[] = [];
  for (let i = 0; i < g.positions.length; i += 3) {
    const p = [0, 1, 2].map((k) => Math.round(g.positions[i + k]! * o.scale[k]! * 1e5) / 1e5), key = p.join();
    let n = seen.get(key);
    if (n === undefined) { n = positions.length / 3; seen.set(key, n); positions.push(...p); }
    at.push(n);
  }
  for (let t = 0; t + 2 < g.indices.length; t += 3) {
    const [a, b, c] = [at[g.indices[t]!]!, at[g.indices[t + 1]!]!, at[g.indices[t + 2]!]!];
    if (a !== b && b !== c && a !== c) indices.push(a, b, c);
  }
  return indices.length ? { shape: { kind: 'mesh', positions, indices }, down: 0 } : null;
}
const away = (o: Pick<SceneObject, 'at' | 'turn'>, down: number): number[] => { const m = turnMatrix(o.turn); return seven([o.at[0] - m[2] * down, o.at[1] - m[5] * down, o.at[2] - m[8] * down], m); };

/** A character as things meet it: a rounded post along each bone, as thick as a body its size has there. */
function bonesOf(doc: SceneDoc, c: Character, anim: Animation): Thing[] {
  const tall = Math.max(0.05, c.joints.head[2] - Math.min(c.joints.ankleL[2], c.joints.ankleR[2]));
  const thick = (name: string) => tall * (name === 'Neck' ? 0.14 : name === 'Hips' || name === 'Chest' ? 0.11 : /Hip$|Leg$/.test(name) ? 0.06 : 0.04);
  const paths = BONE_PAIRS.map((): number[] => []), long = BONE_PAIRS.map(() => 0);
  for (let f = anim.start; f <= anim.end; f++) {
    const { joints } = characterAt(doc, c, f, anim);
    BONE_PAIRS.forEach(([from, to], i) => {
      const p = joints[from], q = joints[to], d = [0, 1, 2].map((k) => q[k]! - p[k]!) as Vec3, l = Math.hypot(...d) || 1e-6, z = d.map((v) => v / l) as Vec3;
      const e: Vec3 = Math.abs(z[2]) < 0.9 ? [0, 0, 1] : [1, 0, 0], n: Vec3 = [e[1] * z[2] - e[2] * z[1], e[2] * z[0] - e[0] * z[2], e[0] * z[1] - e[1] * z[0]], nl = Math.hypot(...n), x = n.map((v) => v / nl) as Vec3;
      const y: Vec3 = [z[1] * x[2] - z[2] * x[1], z[2] * x[0] - z[0] * x[2], z[0] * x[1] - z[1] * x[0]];
      if (f === anim.start) long[i] = l;
      paths[i]!.push(...seven([0, 1, 2].map((k) => (p[k]! + q[k]!) / 2) as Vec3, [x[0], y[0], z[0], x[1], y[1], z[1], x[2], y[2], z[2]]));
    });
  }
  return BONE_NAMES.map((name, i) => ({ as: 'moves', shape: { kind: 'capsule', r: thick(name), half: long[i]! / 2 }, pose: paths[i]!.slice(0, 7), path: paths[i]! }));
}

/** The scene as the shell is asked about it: what falls first, in its order, then what stays and what goes by its keys. */
export function fallAsk(doc: SceneDoc): FallAsk {
  const anim = doc.animation ?? DEFAULT_ANIMATION, start = posedScene(doc, anim.start, false, null, false), bones = bony(doc), grow = patterns(doc), falling = new Set(fallers(doc).map((o) => o.id)), hung = hangers(doc), hanging = new Set(hung.map((o) => o.id));
  const frames = anim.end - anim.start + 1, first: Thing[] = [], rest: Thing[] = [];
  let low = 0;
  for (const o of start.objects) {
    // What grows over the ground is not met: thousands of copies would take minutes.
    if (!solid(o) || (o.place && o.place.part !== 'land') || (o.group && (bones.has(o.group) || grow.has(o.group)))) continue;
    // Cloth is not solid: things fall through it, and it lands on them.
    if (hanging.has(o.id)) continue;
    const made = shapeFor(o), m = turnMatrix(o.turn);
    if (made?.shape.kind === 'mesh') for (let i = 0; i < made.shape.positions.length; i += 3) low = Math.min(low, o.at[2] + m[6] * made.shape.positions[i]! + m[7] * made.shape.positions[i + 1]! + m[8] * made.shape.positions[i + 2]!);
    else if (made) low = Math.min(low, o.at[2] - (made.shape.kind === 'box' ? Math.abs(m[6]) * made.shape.half[0] + Math.abs(m[7]) * made.shape.half[1] + (made.down ? 0 : Math.abs(m[8]) * made.shape.half[2]) : Math.max(made.shape.r, made.shape.kind === 'ball' ? 0 : made.shape.half)));
    if (falling.has(o.id)) {
      const { kg, bounce, grip, push } = stuffOf(o);
      first.push({ as: 'falls', shape: made?.shape ?? { kind: 'ball', r: 0.01 }, pose: away(o, 0), kg, bounce, grip, push });
    } else if (made && (o.keys?.length ?? 0) > 1) {
      const path: number[] = [];
      for (let f = anim.start; f <= anim.end; f++) path.push(...away(poseAt(o.keys!, f), made.down));
      rest.push({ as: 'moves', shape: made.shape, pose: path.slice(0, 7), path });
    } else if (made) rest.push({ as: 'stays', shape: made.shape, pose: away(o, made.down) });
  }
  for (const c of doc.characters ?? []) if (doc.objects.some((o) => o.group === c.name && solid(o))) rest.push(...bonesOf(doc, c, anim));
  // The ground under it all, so that nothing falls for ever: the grid, or lower where something stands lower.
  return { fps: anim.fps, frames, floor: Math.round(low * 1e4) / 1e4, things: [...first, ...rest], ...(hung.length ? { cloths: hung.map((o) => clothAsk(o, anim)) } : {}) };
}

// ---- The runs worked out, by what they were worked out from. ----
const runs = new Map<string, Run | { problem: string } | Promise<void>>();
const KEEP = 12;
let version = 0;
const listeners = new Set<() => void>();
export const onFalls = (l: () => void) => { listeners.add(l); return () => { listeners.delete(l); }; };
export const fallsVersion = () => version;

/** All that how things fall depends on: not colours, names or lights. */
function keyOf(doc: SceneDoc): string {
  const people = doc.characters ?? [], watched = people.some((c) => c.watch) ? doc.objects.find((o) => o.id === doc.camera) : undefined;
  return JSON.stringify([doc.animation ?? DEFAULT_ANIMATION, people, watched && [watched.at, watched.keys], doc.objects.filter(solid).map((o) => [o.id, o.kind, o.at, o.turn, o.scale, o.group, o.falls, o.hangs, o.hangs && [o.line, o.letters], o.keys, o.modifiers, o.mesh?.positions, o.mesh?.indices])]);
}
function runOf(paths: number[][], ids: string[], start: number, doc: SceneDoc): Run {
  const byId = new Map(doc.objects.map((o) => [o.id, o]));
  return { start, paths: new Map(ids.map((id, i) => {
    const p = paths[i] ?? [], out = new Float64Array((p.length / 7) * 6);
    let was = byId.get(id)!.turn;
    for (let f = 0; f * 7 < p.length; f++) {
      const q = p.slice(f * 7 + 3, f * 7 + 7) as [number, number, number, number], turn = f ? nearTurn(turnOf(matrixOfQuaternion(q)), was) : was;
      out.set([p[f * 7]!, p[f * 7 + 1]!, p[f * 7 + 2]!, ...turn], f * 6);
      was = turn;
    }
    return [id, out];
  })) };
}
let last: Run | null = null;
/**
 * The scene knowing how it falls (`run`, which posedScene reads), as far as that is worked out. While a change is being
 * worked out it goes on falling as it last did, so the view does not jump.
 */
export function withFalls(doc: SceneDoc): SceneDoc {
  const ones = loose(doc);
  if (!ones.length) return doc;
  const had = runs.get(keyOf(doc));
  if (had && 'paths' in had) last = had;
  const run = had && 'paths' in had ? had : had && 'problem' in had ? null : last && ones.some((o) => last!.paths.has(o.id) || last!.cloths?.has(o.id)) ? last : null;
  return run ? { ...doc, run } : doc;
}
/** Works out how the scene falls, once: null when it is there, or why it cannot be. */
export async function fallsReady(doc: SceneDoc): Promise<string | null> {
  const ones = fallers(doc), hung = hangers(doc);
  if (!ones.length && !hung.length) return null;
  const key = keyOf(doc);
  if (!runs.has(key)) {
    if (runs.size >= KEEP) for (const [k, v] of runs) if (!(v instanceof Promise)) { runs.delete(k); break; }
    const asked = faller;
    runs.set(key, (async () => {
      await solidsReady(doc);
      const got = await asked(fallAsk(doc)).catch((e: unknown) => ({ problem: e instanceof Error ? e.message : 'How it falls could not be worked out.' }));
      if (asked !== faller) return;
      runs.set(key, 'problem' in got ? got : { ...runOf(got.paths, ones.map((o) => o.id), (doc.animation ?? DEFAULT_ANIMATION).start, doc), ...(hung.length ? { cloths: new Map(hung.map((o, i) => [o.id, clothRun(o, got.cloths?.[i] ?? [], doc.animation ?? DEFAULT_ANIMATION)])) } : {}) });
      version += 1;
      for (const l of [...listeners]) l();
    })());
  }
  const had = runs.get(key);
  if (had instanceof Promise) await had;
  const now = runs.get(key);
  return now && 'problem' in now ? now.problem : null;
}
/** The scene with its fall worked out, for a picture, a film or a file of it. */
export async function fallen(doc: SceneDoc): Promise<SceneDoc> { await fallsReady(doc); return withFalls(doc); }

/** A fall kept as keys: what fell follows them from then on, and can be slowed down, trimmed and changed by hand. */
export function keptAsKeys(doc: SceneDoc): SceneDoc {
  const run = doc.run;
  if (!run) return doc;
  const objects = doc.objects.map((o) => {
    const p = o.falls && run.paths.get(o.id);
    if (!p) return o;
    const keys: Key[] = [];
    for (let i = 0; i * 6 < p.length; i++) keys.push({ frame: run.start + i, at: [p[i * 6]!, p[i * 6 + 1]!, p[i * 6 + 2]!], turn: [p[i * 6 + 3]!, p[i * 6 + 4]!, p[i * 6 + 5]!], scale: [...o.scale], ease: 'linear' });
    return { ...withoutFall(o), keys: thinKeys(keys) };
  });
  // What hangs has no keys: it still needs its run.
  if (run.cloths?.size) return { ...doc, objects };
  const { run: _run, ...rest } = doc;
  return { ...rest, objects };
}
