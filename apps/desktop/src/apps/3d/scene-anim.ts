/**
 * 3D's animation, as Blender's keyframes: an object's place, turn and scale kept at chosen frames (`keys`), and
 * worked out in between. Between two keys the move eases in and out (Blender's Bezier with auto-clamped handles:
 * smooth through the keys, never overshooting one), or goes straight when the first of the two says `ease: "linear"`.
 * The scene's `animation` says how many frames a second and which frames it runs from and to.
 */
import { posedCharacters, type Pose as BodyPose } from './scene-character';
import type { SceneDoc, SceneObject, Vec3 } from './scene-format';
import { grownScene } from './scene-places';
import { hasHair, withHair, type Moves } from './scene-hair';
import { madeWorlds } from './scene-worlds';

export interface Key { frame: number; at: Vec3; turn: Vec3; scale: Vec3; ease?: 'linear' }
export interface Animation { fps: number; start: number; end: number }
export interface Pose { at: Vec3; turn: Vec3; scale: Vec3 }

/** What a thing that falls is made of, and what was set by hand: its weight (kg), bounce, grip, and a push at the start (metres a second). */
export type Made = 'steel' | 'wood' | 'rubber' | 'stone';
export interface Fall { made: Made; kg?: number; bounce?: number; grip?: number; push?: Vec3 }
/**
 * It hangs, folds and blows about as cloth does (a line: as a rope does); scene-cloth.ts has what each stuff is like.
 * `held`: by its top corners (a rope: both ends), its top edge (a rope: one end), or where it touches something, which
 * takes it along; missing: nothing holds it. `wind` in metres a second; `puff`: how much room there is in a closed
 * shape when it is blown up, times its own (none when missing).
 */
export type ClothMade = 'silk' | 'cotton' | 'wool' | 'leather' | 'rubber';
export type Held = 'corners' | 'edge' | 'touching';
export interface Hang { made: ClothMade; held?: Held; wind?: Vec3; puff?: number }
/** How a cloth hangs: its corners at every frame, in metres where they are in the scene, and its triangles (none: a rope, thick as `thick` says at each). */
export interface Hung { path: Float32Array; corners: number; indices: number[]; uvs?: number[]; thick?: number[]; closed?: boolean; /** Its corners as it was made. */ rest?: Float32Array }
/** Where what falls is, from frame `start` on (scene-falls.ts works it out): for each object six numbers a frame, its place and its turn. */
export interface Run { start: number; paths: ReadonlyMap<string, Float64Array>; cloths?: ReadonlyMap<string, Hung> }

export const DEFAULT_ANIMATION: Animation = { fps: 24, start: 1, end: 120 };
export const FPS_CHOICES = [24, 25, 30, 60] as const;
export const MAX_FRAME = 100_000;
export const MAX_KEYS = 1000;

const num = (v: unknown, d: number, lo: number, hi: number) => (typeof v === 'number' && Number.isFinite(v) ? Math.min(hi, Math.max(lo, v)) : d);
const vec = (v: unknown, d: Vec3): Vec3 => (Array.isArray(v) && v.length === 3 ? [num(v[0], d[0], -1e6, 1e6), num(v[1], d[1], -1e6, 1e6), num(v[2], d[2], -1e6, 1e6)] : [...d]);

/** The scene's frames as the file has them, with Blender's start (24 a second, frames 1 to 120) for what is missing. */
export function readAnimation(v: unknown): Animation | undefined {
  if (!v || typeof v !== 'object') return undefined;
  const r = v as Record<string, unknown>;
  const fps = Math.round(num(r.fps, 24, 1, 120));
  const start = Math.round(num(r.start, 1, 0, MAX_FRAME));
  const end = Math.round(num(r.end, Math.max(start, 120), start, MAX_FRAME));
  return { fps, start, end };
}

/** An object's keys as the file has them: whole frames, in order, one per frame, the last written winning. */
export function readKeys(v: unknown, o: Pick<SceneObject, 'at' | 'turn' | 'scale'>): Key[] | undefined {
  if (!Array.isArray(v)) return undefined;
  const byFrame = new Map<number, Key>();
  for (const k of v.slice(0, MAX_KEYS)) {
    if (!k || typeof k !== 'object') continue;
    const r = k as Record<string, unknown>;
    if (typeof r.frame !== 'number' || !Number.isFinite(r.frame)) continue;
    const frame = Math.round(num(r.frame, 1, -MAX_FRAME, MAX_FRAME));
    byFrame.set(frame, { frame, at: vec(r.at, o.at), turn: vec(r.turn, o.turn), scale: vec(r.scale, o.scale), ...(r.ease === 'linear' ? { ease: 'linear' as const } : {}) });
  }
  const keys = [...byFrame.values()].sort((a, b) => a.frame - b.frame);
  return keys.length ? keys : undefined;
}

/** What falls as the file has it; nothing when it is not said, or not in a way 3D knows. */
export function readFall(v: unknown): Fall | undefined {
  if (!v || typeof v !== 'object' || Array.isArray(v)) return undefined;
  const r = v as Record<string, unknown>, given = (k: string, lo: number, hi: number) => (typeof r[k] === 'number' && Number.isFinite(r[k]) ? { [k]: num(r[k], lo, lo, hi) } : {});
  const push = vec(r.push, [0, 0, 0]).map((x) => Math.max(-100, Math.min(100, x))) as Vec3;
  return { made: r.made === 'steel' || r.made === 'rubber' || r.made === 'stone' ? r.made : 'wood', ...given('kg', 0.001, 100_000), ...given('bounce', 0, 1), ...given('grip', 0, 1), ...(push.some((x) => x) ? { push } : {}) };
}
/** How a thing hangs as the file has it. */
export function readHang(v: unknown): Hang | undefined {
  if (!v || typeof v !== 'object' || Array.isArray(v)) return undefined;
  const r = v as Record<string, unknown>, wind = vec(r.wind, [0, 0, 0]).map((x) => Math.max(-60, Math.min(60, x))) as Vec3, puff = num(r.puff, 0, 0, 5);
  return { made: r.made === 'silk' || r.made === 'wool' || r.made === 'leather' || r.made === 'rubber' ? r.made : 'cotton', ...(r.held === 'corners' || r.held === 'edge' || r.held === 'touching' ? { held: r.held } : {}), ...(wind.some((x) => x) ? { wind } : {}), ...(puff ? { puff } : {}) };
}
/** The object, no longer falling or hanging. */
export function withoutFall<T extends SceneObject>(o: T): T { const { falls: _falls, hangs: _hangs, ...rest } = o; return rest as T; }

/** The object where its fall has it at `frame` (any number, between frames too), or null when that is not worked out. */
export function fallenAt<T extends SceneObject>(o: T, run: Run | undefined, frame: number): T | null {
  const p = o.falls && run?.paths.get(o.id);
  if (!run || !p?.length) return null;
  const f = Math.min(p.length / 6 - 1, Math.max(0, frame - run.start)), i = Math.floor(f), t = f - i, a = i * 6, b = Math.min(p.length - 6, a + 6);
  if (f === 0) return o;
  const v = [0, 1, 2, 3, 4, 5].map((k) => p[a + k]! + (p[b + k]! - p[a + k]!) * t);
  return { ...o, at: [v[0]!, v[1]!, v[2]!], turn: [v[3]!, v[4]!, v[5]!] };
}

/** A cloth or a rope as it hangs at `frame`, or null when that is not worked out: a shape of its own, still round the object's place. `whole` even at the first frame. */
export function hungAt<T extends SceneObject>(o: T, run: Run | undefined, frame: number, whole = false): T | null {
  const h = o.hangs && run?.cloths?.get(o.id);
  if (!run || !h?.path.length) return null;
  const n = h.corners * 3, last = h.path.length / n - 1, f = Math.min(last, Math.max(0, frame - run.start)), i = Math.floor(f), t = f - i, a = i * n, b = Math.min(last, i + 1) * n;
  if (f === 0 && !whole) return posed(o, run.start);
  const at = o.at, positions = new Array<number>(n);
  for (let k = 0; k < n; k++) positions[k] = h.path[a + k]! + (h.path[b + k]! - h.path[a + k]!) * t - at[k % 3]!;
  const { modifiers: _modifiers, line: _line, letters: _letters, mesh: _mesh, ...rest } = o, still = { turn: [0, 0, 0] as Vec3, scale: [1, 1, 1] as Vec3 };
  if (h.indices.length) return { ...rest, ...still, kind: 'mesh', smooth: true, mesh: { positions, indices: h.indices, ...(h.uvs ? { uvs: h.uvs } : {}), ...(h.rest ? { rest: h.rest } : {}) } } as unknown as T;
  const points = h.thick!.map((wide, k) => ({ at: [positions[k * 3]!, positions[k * 3 + 1]!, positions[k * 3 + 2]!] as Vec3, ...(wide === 1 ? {} : { wide }) }));
  return { ...rest, ...still, line: { ...o.line!, points, form: 'pipe' } } as T;
}

const channels = (k: Pose): number[] => [...k.at, ...k.turn, ...k.scale];
const fromChannels = (c: number[]): Pose => ({ at: [c[0]!, c[1]!, c[2]!], turn: [c[3]!, c[4]!, c[5]!], scale: [c[6]!, c[7]!, c[8]!] });

/** How steep each number runs through key `i`: flat at the ends and where it turns back, else Catmull-Rom's slope. */
function slope(keys: readonly Key[], values: readonly number[][], i: number, c: number): number {
  if (i <= 0 || i >= keys.length - 1) return 0;
  const a = values[i - 1]![c]!, b = values[i]![c]!, n = values[i + 1]![c]!;
  if ((b - a) * (n - b) <= 0) return 0;
  return (n - a) / (keys[i + 1]!.frame - keys[i - 1]!.frame);
}

/** Place, turn and scale at `frame` (any number, between frames too). */
export function poseAt(keys: readonly Key[], frame: number): Pose {
  const first = keys[0]!, last = keys[keys.length - 1]!;
  if (frame <= first.frame) return fromChannels(channels(first));
  if (frame >= last.frame) return fromChannels(channels(last));
  let i = 0;
  while (keys[i + 1]!.frame <= frame) i++;
  const k0 = keys[i]!, k1 = keys[i + 1]!;
  const h = k1.frame - k0.frame, t = (frame - k0.frame) / h;
  const values = keys.map(channels);
  const v0 = values[i]!, v1 = values[i + 1]!;
  if (k0.ease === 'linear') return fromChannels(v0.map((a, c) => a + (v1[c]! - a) * t));
  const t2 = t * t, t3 = t2 * t;
  const h00 = 2 * t3 - 3 * t2 + 1, h10 = t3 - 2 * t2 + t, h01 = -2 * t3 + 3 * t2, h11 = t3 - t2;
  return fromChannels(v0.map((a, c) => h00 * a + h10 * h * slope(keys, values, i, c) + h01 * v1[c]! + h11 * h * slope(keys, values, i + 1, c)));
}

/** The object where it is at `frame`: its keys worked out, or as it is when it has none. */
export function posed<T extends SceneObject>(o: T, frame: number): T {
  if (!o.keys?.length) return o;
  const p = poseAt(o.keys, frame);
  return { ...o, at: p.at, turn: p.turn, scale: p.scale };
}

/**
 * Every object where it is at `frame`, and every character as it holds itself there. `built` leaves the characters
 * standing as they were made (while their shapes are changed), and what falls where it starts; `held` shows one in a
 * pose being tried. What grows over the ground (scene-places.ts) is there in all its copies, unless `built`. What falls is where its run has it, when that is worked out, and else where it starts.
 */
export function posedScene(at: SceneDoc, frame: number, built = false, held: { name: string; pose: BodyPose } | null = null, falling = true, bare = false): SceneDoc {
  // Rain and snow go by the film's own clock.
  const doc = at.world.falls ? { ...at, world: { ...at.world, second: frame / (at.animation ?? DEFAULT_ANIMATION).fps } } : at;
  // A character's things go with its bones, not by keys of their own.
  const bones = new Set((doc.characters ?? []).map((c) => c.name)), alone = (o: SceneObject) => !(o.group && bones.has(o.group));
  const keyed = doc.objects.some((o) => (o.keys?.length || o.falls || o.hangs) && alone(o))
    ? { ...doc, objects: doc.objects.map((o) => (!alone(o) ? o : o.hangs ? (built || !(falling || bare) ? posed(o, frame) : hungAt(o, doc.run, frame) ?? posed(o, doc.animation?.start ?? DEFAULT_ANIMATION.start)) : o.falls ? (built || !(falling || bare) ? o : fallenAt(o, doc.run, frame) ?? o) : posed(o, frame))) } : doc;
  if (built) return withHair(madeWorlds(keyed), frame, null);
  const now = bones.size ? posedCharacters(keyed, frame, doc.animation ?? DEFAULT_ANIMATION, held) : keyed;
  if (!falling || !hasHair(now)) return grownScene(now);
  // `bare` is the same without its hair, which asks for the frames before this one.
  const { fps, start } = doc.animation ?? DEFAULT_ANIMATION;
  return grownScene(withHair(now, frame, { fps, start, at: (f) => posedScene(at, f, false, null, false, true), moves: (o) => movesOf(doc, o.id, bones, !!held) }));
}

const runNumbers = new WeakMap<Run, number>();
let runs = 0;
/** What the way an object moves goes by, said in full, for what follows it from frame to frame (its hair); null when it stands still. */
function movesOf(doc: SceneDoc, id: string, bones: ReadonlySet<string>, held: boolean): Moves | null {
  const o = doc.objects.find((x) => x.id === id), run = doc.run, time = JSON.stringify(doc.animation ?? null);
  if (!o) return null;
  if (o.group && bones.has(o.group)) {
    const c = doc.characters!.find((x) => x.name === o.group)!;
    return { key: `${id} ${time} ${JSON.stringify([c, c.watch && doc.objects.find((x) => x.id === doc.camera)])} ${JSON.stringify([o.at, o.turn, o.scale, o.person?.who])}`, swings: !held && !!(c.moves.length || c.poses.length || c.watch) };
  }
  if (run && (o.hangs ? run.cloths?.has(id) : o.falls && run.paths.has(id))) { let n = runNumbers.get(run); if (!n) runNumbers.set(run, (n = ++runs)); return { key: `${id} ${time} run ${n}`, swings: true }; }
  return !o.falls && !o.hangs && (o.keys?.length ?? 0) > 1 ? { key: `${id} ${time} ${JSON.stringify([o.keys, o.kind, o.modifiers, o.mesh?.positions.length])}`, swings: true } : null;
}

/** The keys with one at `frame` holding `pose` (replacing one there, keeping its ease). */
export function setKey(keys: readonly Key[], frame: number, pose: Pose): Key[] {
  const f = Math.round(frame);
  const had = keys.find((k) => k.frame === f);
  const key: Key = { frame: f, at: [...pose.at], turn: [...pose.turn], scale: [...pose.scale], ...(had?.ease ? { ease: had.ease } : {}) };
  return [...keys.filter((k) => k.frame !== f), key].sort((a, b) => a.frame - b.frame);
}

const same = (a: readonly number[], b: readonly number[]) => a.every((v, i) => Math.abs(v - b[i]!) < 1e-9);
/** Whether the object has been moved, turned or scaled away from `pose`. */
export function movedFrom(o: Pose, pose: Pose): boolean {
  return !same(o.at, pose.at) || !same(o.turn, pose.turn) || !same(o.scale, pose.scale);
}

/** The next key after `frame` (or before it, going back) among these objects' keys, or null. */
export function nextKey(objects: readonly SceneObject[], frame: number, back = false): number | null {
  let best: number | null = null;
  for (const o of objects) for (const k of o.keys ?? []) {
    if (back ? k.frame < frame && (best === null || k.frame > best) : k.frame > frame && (best === null || k.frame < best)) best = k.frame;
  }
  return best;
}

/** The frames that have keys among these objects, each once, in order. */
export function keyFrames(objects: readonly SceneObject[]): number[] {
  return [...new Set(objects.flatMap((o) => (o.keys ?? []).map((k) => k.frame)))].sort((a, b) => a - b);
}

/** The frame after `frame` when playing: one on, back to the start after the end. */
export function playOn(anim: Animation, frame: number, frames = 1): number {
  const span = anim.end - anim.start + 1;
  const next = frame + frames;
  if (next > anim.end || next < anim.start) return anim.start + ((((next - anim.start) % span) + span) % span);
  return next;
}
